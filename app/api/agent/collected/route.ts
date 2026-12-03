import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";
export const runtime = "nodejs";

/** Backward-compatible acknowledgement; the store's verified handover completes a collection. */
const post = async (req: Request) => {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  const limited = await enforceShared(req, "claim", actor.userId);
  if (limited) return limited;
  let body;
  try { body = await req.json(); } catch { return jsonError("Confirm the collected order", 400); }
  if (typeof body?.bookingId !== "string" || body.confirmed !== true) return jsonError("Confirm the collected order", 400);
  const booking = await prisma.booking.findUnique({ where: { id: body.bookingId }, select: { userId: true, fulfillment: true, vendorId: true, driverId: true, status: true, otpVerified: true } });
  if (!booking || booking.userId !== actor.userId || !booking.vendorId || booking.fulfillment !== "collection" || booking.driverId) return jsonError("Order not found", 404);
  if (booking.status === "COMPLETED" && booking.otpVerified) return jsonOk({ ok: true });
  return jsonError("Share your handover code with the store at collection. The store must verify it before this order can complete.", 409);
};
export const POST = observed("/api/agent/collected", post);
