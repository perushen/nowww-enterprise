import type { Identity } from "@/lib/auth/identity";
import { only, readJsonObject, requireCents, requireId, requireString, ValidationError } from "@/lib/validate";
import { LiveCashError, type CashConsent } from "./policy";
import type { liveCashService } from "./service";
import { cashIntakeAllowed } from "./release";

type Dependencies = {
  env: Record<string, string | undefined>;
  flowProven: boolean;
  origin: string;
  identity: (request: Request) => Promise<Identity | null>;
  limit: (request: Request, actorId: string) => Promise<Response | null | undefined>;
  service: Pick<ReturnType<typeof liveCashService>, "checkoutState" | "review" | "select">;
};
const ref = /^[A-Za-z0-9_-]{3,96}$/;
export function isCashCustomer(env: Dependencies["env"], actor: Identity | null): actor is Identity {
  const cohort = (env.NOWWW_LIVE_COD_CUSTOMERS ?? "").split(",").map(id => id.trim()).filter(Boolean);
  return !!actor && actor.mode === "supabase" && !!actor.supabaseId && actor.role === "USER" &&
    cohort.length > 0 && cohort.length <= 50 && cohort.every(id => ref.test(id)) && cohort.includes(actor.userId);
}
const reply = (body: Record<string, unknown>, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

function consentFrom(body: Record<string, unknown>): CashConsent {
  only(body, ["bookingId", "reviewId", "currency", "termsRevision", "goodsCents", "deliveryCents", "totalCents", "confirmed"]);
  const bookingId = requireId(body, "bookingId", "Order");
  const reviewId = requireString(body, "reviewId", { min: 64, max: 64 });
  const termsRevision = requireString(body, "termsRevision", { min: 3, max: 96 });
  const goodsCents = requireCents(body, "goodsCents", { min: 1, max: 100_000 });
  const deliveryCents = requireCents(body, "deliveryCents", { min: 1, max: 100_000 });
  const totalCents = requireCents(body, "totalCents", { min: 1, max: 100_000 });
  if (!/^[a-f0-9]{64}$/.test(reviewId) || !ref.test(termsRevision) || body.confirmed !== true ||
      body.currency !== "zar" || goodsCents + deliveryCents !== totalCents) {
    throw new ValidationError("Review and confirm the exact cash amount first.");
  }
  return { bookingId, reviewId, currency: "zar", termsRevision, goodsCents, deliveryCents, totalCents, confirmed: true };
}

export function cashCustomerHandler(d: Dependencies) {
  return async (req: Request): Promise<Response> => {
    if (!cashIntakeAllowed(d.env, d.flowProven)) return reply({ available: false }, 404);
    // This customer surface is first-party web only; reject cross-origin posts
    // even if the browser has a valid session cookie. Native has no live lane.
    if (req.method === "POST" && (req.headers.get("origin") !== d.origin ||
        req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")) {
      return reply({ error: "Open checkout on NOWWW to confirm cash on delivery." }, 403);
    }
    try {
      const actor = await d.identity(req);
      if (!actor || actor.mode !== "supabase" || !actor.supabaseId) return reply({ error: "Sign in to NOWWW." }, 401);
      if (!isCashCustomer(d.env, actor)) return reply({ available: false }, 404);
      const limited = await d.limit(req, actor.userId);
      if (limited) return limited;
      if (req.method === "GET") {
        const query = new URL(req.url).searchParams;
        if (query.size !== 1 || !query.has("bookingId")) return reply({ error: "Choose an order." }, 400);
        const bookingId = requireId({ bookingId: query.get("bookingId") }, "bookingId", "Order");
        const prior = await d.service.checkoutState(actor, bookingId);
        if (prior) return reply({ available: true, selected: true, ...prior });
        return reply({ available: true, review: await d.service.review(actor, bookingId) });
      }
      const consent = consentFrom(await readJsonObject(req));
      const result = await d.service.select(actor, consent.bookingId, consent);
      return reply({ selected: true, ...result, dispatched: false });
    } catch (error) {
      if (error instanceof ValidationError) return reply({ error: "Review the cash details and try again." }, 400);
      if (error instanceof LiveCashError) {
        if (req.method === "GET" || ["ORDER", "ROLE", "ELIGIBILITY", "DISABLED", "TERMS"].includes(error.code)) {
          return reply({ available: false }, 404);
        }
        return reply({ error: error.message }, 409);
      }
      return reply({ error: "Cash checkout could not be verified. Refresh the order before choosing a payment method." }, 500);
    }
  };
}
