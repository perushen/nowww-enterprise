import { jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { noahAvailable } from "@/lib/ai/noah";
import { answerFromCatalogue } from "@/lib/noah-answer";
import { detectSafety, safetyResponse } from "@/lib/safety";
import { resolveIdentity } from "@/lib/auth/identity";
import { loadCustomerProfile, mayPersonalise } from "@/lib/noah-customer-profile-store";
import { emptyCustomerProfile, suggestProfileLearning } from "@/lib/noah-customer-profile";
import { webNoahHistory } from "@/lib/noah-context";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  // Anonymous and it reads the catalogue on every call. When reasoning is
  // enabled each call is also billed by the provider, so it is counted against
  // the tighter allowance in that case.
  const limited = enforce(req, noahAvailable() ? "externalAi" : "publicRead");
  if (limited) return limited;
  let body;
  try { body = await req.json(); } catch { return jsonError("Invalid JSON", 400); }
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
  const areaRaw = typeof body.location?.city === "string" ? body.location.city
    : typeof body.area === "string" ? body.area
    : "";
  const area = areaRaw.trim().slice(0, 80) || undefined;
  let profile = emptyCustomerProfile();
  try { const actor = await resolveIdentity(req); if (mayPersonalise(actor)) profile = await loadCustomerProfile(actor); } catch { /* Optional memory must never take down shopping. */ }
  const preferenceSuggestion = suggestProfileLearning(message, profile);
  if (preferenceSuggestion && /^(remember|i usually|we usually|my usual|my household|we are a household)/i.test(message) && !/\b(get|buy|order|find|plan|curry|braai)\b/i.test(message)) { const result = jsonOk({ reply: "That can help me make future suggestions more useful. Shall I remember it?", products: [], actions: [], agent: "Noah", preferenceSuggestion, needsClarification: true }); result.headers.set("Cache-Control", "no-store"); return result; }
  const result = jsonOk({ ...await answerFromCatalogue({ message, history, area, profile }), ...(preferenceSuggestion ? { preferenceSuggestion } : {}) });
  result.headers.set("Cache-Control", "no-store");
  return result;
}

