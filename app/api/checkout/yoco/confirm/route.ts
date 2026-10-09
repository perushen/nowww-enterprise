import { NextResponse } from "next/server";
import { resolveIdentity } from "@/lib/auth/identity";
import { prisma } from "@/lib/prisma";
import { yocoId } from "@/lib/yoco";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Reads signed-receipt settlement only. A redirect never proves payment. */
export async function GET(request: Request) {
  const identity = await resolveIdentity(request);
  if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const bookingId = new URL(request.url).searchParams.get("booking_id");
  if (!yocoId(bookingId)) return NextResponse.json({ error: "Invalid order reference" }, { status: 400 });
  const attempt = await prisma.yocoAttempt.findUnique({ where: { bookingId }, include: { booking: true } });
  if (!attempt || attempt.booking.userId !== identity.userId || attempt.booking.paymentProvider !== "yoco") return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  const status = attempt.booking.paymentStatus;
  return NextResponse.json({ bookingId, paymentStatus: status === "PAID" && attempt.paymentId && attempt.status === "PAID" ? "paid" : status === "FAILED" && attempt.status === "FAILED" ? "failed" : status === "REFUNDED" && attempt.refundId && attempt.refundStatus === "succeeded" && attempt.status === "REFUNDED" ? "refunded" : "pending",
    testMode: attempt.mode === "test" }, { headers: { "Cache-Control": "no-store" } });
}
