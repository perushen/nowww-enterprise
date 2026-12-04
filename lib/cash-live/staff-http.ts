import type { AppRole, Identity } from "@/lib/auth/identity";
import { LiveCashError } from "./policy";
import { only, readJsonObject, requireBool, requireCents, requireId, ValidationError } from "@/lib/validate";

type Action = "collect" | "remit";
type CollectionReceipt = { bookingId: string; amountCents: number; custody: "WITH_GENERAL" | "REMITTED" };
type Service = {
  collect(actor: Identity, bookingId: string, input: { amountCents: number; pin: string; confirmed: true }):
    Promise<{ ok: false } | { ok: true; reused: boolean; receipt: CollectionReceipt }>;
  remit(actor: Identity, bookingId: string, input: { amountCents: number; receiptRef: string; confirmed: true }):
    Promise<{ amountCents: number; custody: "REMITTED"; reused: boolean }>;
};
type StaffDependencies = {
  requireTerms(): unknown;
  identify(req: Request): Promise<Identity | null>;
  limit(key: string): Promise<{ allowed: boolean; shared: boolean; retryAfterSeconds: number }>;
  service: Service;
};

const expectedRole: Record<Action, AppRole> = { collect: "DRIVER", remit: "ADMIN" };

function reply(result: unknown, status = 200, headers?: Record<string, string>) {
  return Response.json(result, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
}

const hidden = () => reply({ error: "Cash handover not found." }, 404);
const unavailable = () => reply({ error: "Cash handover could not be verified. Refresh and ask Ops to confirm before retrying." }, 503);
const mismatch = () => reply({ code: "PIN", error: "The customer handover PIN did not match." }, 409);
const safeConflict = (err: LiveCashError, action: Action) => {
  switch (err.code) {
    case "DISABLED": return hidden();
    case "TERMS": return unavailable();
    case "ORDER":
    case "ROLE":
    case "ELIGIBILITY": return hidden();
    case "REVIEW_CHANGED": return action === "collect" ? hidden() : reply({ code: "REVIEW", error: "Ask Ops to review the existing custody terms." }, 409);
    case "PIN": return mismatch();
    case "AMOUNT": return reply({ code: "AMOUNT", error: "Confirm the exact cash amount." }, 409);
    case "LOCATION": return reply({ code: "LOCATION", error: "A fresh location at the delivery point is required." }, 409);
    case "PIN_LOCK": return reply({ code: "PIN_LOCK", error: "Ask Ops to review this handover." }, 409);
    default: return reply({ code: "REVIEW", error: "This cash handover could not be recorded. Ask Ops to review." }, 409);
  }
};

export function cashStaffHandler(action: Action, deps: StaffDependencies) {
  return async (req: Request) => {
    try {
      // No public probe when off; do not parse body or look up identities.
      try { deps.requireTerms(); } catch (err) {
        if (err instanceof LiveCashError && ["DISABLED", "TERMS"].includes(err.code)) return hidden();
        throw err;
      }
      // An ambient browser cookie must not authorize cross-site mutations.
      if (req.headers.get("sec-fetch-site") === "cross-site") return reply({ error: "This request is not allowed." }, 403);
      if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        return reply({ error: "Send a JSON request." }, 415);
      }

      const actor = await deps.identify(req);
      if (!actor || actor.mode !== "supabase" || !actor.supabaseId) {
        return reply({ error: "Sign in to continue." }, 401);
      }
      // requireRole() has an admin override. There is no override for General custody.
      if (actor.role !== expectedRole[action]) return reply({ error: "This role cannot record that cash action." }, 403);

      const body = await readJsonObject(req);
      only(body, ["bookingId", "amountCents", "confirmed", action === "collect" ? "pin" : "receiptRef"]);
      const bookingId = requireId(body, "bookingId", "Order");
      const amountCents = requireCents(body, "amountCents", { min: 1, max: 100_000, label: "Cash amount" });
      if (!requireBool(body, "confirmed", "Confirmation")) throw new ValidationError("Confirmation is required.");
      const pin = body.pin;
      const receiptRef = body.receiptRef;
      if (action === "collect" && (typeof pin !== "string" || !/^[0-9]{6}$/.test(pin))) {
        throw new ValidationError("Use the six-digit customer handover PIN.");
      }
      if (action === "remit" && (typeof receiptRef !== "string" || !/^[A-Za-z0-9_-]{3,128}$/.test(receiptRef))) {
        throw new ValidationError("Use a valid custody receipt reference.");
      }

      // The DB counter supplements, rather than replaces, the transactional
      // per-order PIN attempt limit. Do not mutate custody if it is degraded.
      const bound = await deps.limit(`live-cash:${action}:${actor.userId}`);
      if (!bound.shared) return unavailable();
      if (!bound.allowed) return reply({ error: "Too many attempts. Wait and try again." }, 429, { "Retry-After": String(bound.retryAfterSeconds) });

      if (action === "collect" && typeof pin === "string") {
        const result = await deps.service.collect(actor, bookingId, { amountCents, pin, confirmed: true });
        if (!result.ok) return mismatch();
        const { bookingId: id, amountCents: actual, custody } = result.receipt;
        return reply({ ok: true, reused: result.reused, receipt: { bookingId: id, amountCents: actual, custody } });
      }
      if (action === "remit" && typeof receiptRef === "string") {
        const { reused, amountCents: actual, custody } = await deps.service.remit(actor, bookingId, { amountCents, receiptRef, confirmed: true });
        return reply({ ok: true, reused, amountCents: actual, custody });
      }

      return unavailable();
    } catch (err) {
      // Do not echo unexpected field names, ORM text or request values.
      if (err instanceof ValidationError) return reply({ error: "Check the order reference, cash amount and confirmation fields." }, 400);
      if (err instanceof LiveCashError) return safeConflict(err, action);
      return unavailable();
    }
  };
}
