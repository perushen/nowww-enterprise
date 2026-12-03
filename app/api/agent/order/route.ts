import { jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { noahAvailable } from "@/lib/ai/noah";
import { answerFromCatalogue } from "@/lib/noah-answer";
import { detectSafety, safetyResponse } from "@/lib/safety";
import { resolveIdentity } from "@/lib/auth/identity";
import { loadCustomerProfile, mayPersonalise } from "@/lib/noah-customer-profile-store";
import { emptyCustomerProfile, suggestProfileLearning } from "@/lib/noah-customer-profile";
import { noahDialogue, webNoahHistory } from "@/lib/noah-context";
import { NoahRequestError, readNoahRequest } from "@/lib/noah/request";
import { noahOrderRead } from "@/lib/noah/order-read";
import { NoahActionError, prepareSupportAction, supportRequest } from "@/lib/noah/support-action";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  // Anonymous and it reads the catalogue on every call. When reasoning is
  // enabled each call is also billed by the provider, so it is counted against
  // the tighter allowance in that case.
  const limited = enforce(req, noahAvailable() || process.env.NOAH_PUBLIC_RESEARCH_ENABLED === "true" ? "externalAi" : "publicRead");
  if (limited) return limited;
  let body;
  try { body = await readNoahRequest(req); } catch (error) { return jsonError(error instanceof NoahRequestError ? error.message : "Invalid JSON", error instanceof NoahRequestError ? error.status : 400); }
  if (!body || typeof body.message !== "string" || !body.message.trim() || body.message.length > 2000) return jsonError("Enter a request of up to 2,000 characters.", 400);
  const message = body.message.trim();

  // Before the catalogue, before any model. Someone in danger must not wait on a
  // language model, must not have their words sent to a third party, and must
  // never be offered dinner. Checked on the latest message only: a past request
  // for help must not keep hijacking an ordinary follow-up.
  const danger = detectSafety(message);
  if (danger) {
    const safety = safetyResponse(danger);
    return jsonOk({
      mode: "safety",
      reply: safety.reply,
      safety,
      products: [],
      actions: [],
      agent: "Noah",
      bookingId: null,
      bookingIds: [],
      bookings: [],
      model: "safety",
      needsClarification: false,
      catalogueAvailable: true,
    });
  }

  const history = webNoahHistory(body.history);
  // The town the customer is shopping in, so "the airport" can be resolved to a
  // real one. An area, never coordinates.
  const location = body.location && typeof body.location === "object" ? body.location as Record<string, unknown> : undefined;
  const areaRaw = typeof location?.city === "string" ? location.city
    : typeof body.area === "string" ? body.area
    : "";
  const area = areaRaw.trim().slice(0, 80) || undefined;
  let profile = emptyCustomerProfile();
  let actor:Awaited<ReturnType<typeof resolveIdentity>>=null;
  try { actor = await resolveIdentity(req); if (mayPersonalise(actor)) profile = await loadCustomerProfile(actor); } catch { /* Optional memory must never take down shopping. */ }
  const supportArgs = supportRequest(message);
  if (supportArgs) {
    try {
      const supportDraft = await prepareSupportAction(supportArgs, actor);
      return jsonOk({ reply: "I’ve prepared your support report. Edit anything below, then review and confirm to submit it. It has not been sent.", supportDraft, products: [], actions: [], agent: "Noah", model: "authorized-support-draft", bookingId: null }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return jsonOk({ reply: error instanceof NoahActionError ? error.message : "I could not prepare that support report. Nothing was sent. Open Support or try again later.", products: [], actions: [], agent: "Noah", model: "authorized-support-draft", bookingId: null, needsClarification: true }, { headers: { "Cache-Control": "no-store" } });
    }
  }
  // Deterministic, read-only tool calls keep private order state out of model
  // context. The actual resolver identity supplies resource/role authorization.
  const orderReply = await noahOrderRead(message, actor);
  if (orderReply !== null) {
    const result = jsonOk({ reply: orderReply, products: [], actions: [], agent: "Noah", bookingId: null, bookingIds: [], bookings: [], model: "authorized-order-read", needsClarification: !actor, catalogueAvailable: false });
    result.headers.set("Cache-Control", "no-store");
    return result;
  }
  const preferenceSuggestion = suggestProfileLearning(message, profile);
  if (preferenceSuggestion && /^(remember|i usually|we usually|my usual|my household|we are a household)/i.test(message) && !/\b(get|buy|order|find|plan|curry|braai)\b/i.test(message)) { const result = jsonOk({ reply: "That can help me make future suggestions more useful. Shall I remember it?", products: [], actions: [], agent: "Noah", preferenceSuggestion, needsClarification: true }); result.headers.set("Cache-Control", "no-store"); return result; }
  const result = jsonOk({ ...await answerFromCatalogue({ message, history, conversation:noahDialogue(body.conversation), area, profile,signal:req.signal,...(actor?{actor:{userId:actor.userId,role:actor.role}}:{}) }), ...(preferenceSuggestion ? { preferenceSuggestion } : {}) });
  result.headers.set("Cache-Control", "no-store");
  return result;
}

