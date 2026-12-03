import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { fulfilMerchantOrder, MerchantActionError } from "@/lib/merchant-fulfilment";
import { enforce } from "@/lib/rate-limit";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  let body;
  try { body = await req.json(); } catch { return jsonError("Invalid order action", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.bookingId !== "string" || !body.bookingId.trim() || body.bookingId.length > 150 || body.action && !["prepare", "ready", "reject"].includes(body.action)) return jsonError("Invalid order action", 400);
  const action = body.action || "prepare";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (action === "reject" && (reason.length < 10 || reason.length > 1000)) return jsonError("Describe why the store cannot fulfil this order (10–1000 characters)", 400);
  const limited = enforce(req, "claim", actor.userId, "Too many order actions. Wait a moment and try again.");
  if (limited) return limited;
  try { return jsonOk(await fulfilMerchantOrder(actor.userId, body.bookingId, action, reason)); }
  catch (error) { return jsonError(error instanceof MerchantActionError ? error.message : "Could not update order. Refresh and check its current state.", error instanceof MerchantActionError ? error.status : 409); }
}
