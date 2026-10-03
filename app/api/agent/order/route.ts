import { jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { noahAvailable } from "@/lib/ai/noah";
import { answerFromCatalogue } from "@/lib/noah-answer";
import { detectSafety, safetyResponse } from "@/lib/safety";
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

  const history: string[] = Array.isArray(body.history) ? body.history.slice(-6).filter((h: {role?:unknown;content?:unknown}) => h?.role === "user" && typeof h.content === "string").map((h: {content:string}) => h.content.slice(0,2000)) : [];
  // The town the customer is shopping in, so "the airport" can be resolved to a
  // real one. An area, never coordinates.
  const areaRaw = typeof body.location?.city === "string" ? body.location.city
    : typeof body.area === "string" ? body.area
    : "";
  const area = areaRaw.trim().slice(0, 80) || undefined;
  return jsonOk(await answerFromCatalogue({ message, history, area }));
}

