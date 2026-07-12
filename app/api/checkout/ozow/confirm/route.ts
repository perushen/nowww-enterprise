import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { fetchOzowTransactionStatus, hasOzow } from "@/lib/ozow";
import { markBookingPaid } from "@/lib/payments";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Client success page poll after Ozow browser redirect. */
export async function GET(req: Request) {
  const ref = new URL(req.url).searchParams.get("ref");
  if (!ref) {
    return NextResponse.json({ error: "ref required" }, { status: 400 });
  }

  try {
    const booking = await prisma.booking.findFirst({
      where: { ozowReference: ref },
    });
    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    if (booking.paymentStatus === "PAID") {
      return NextResponse.json({
        ok: true,
        bookingId: booking.id,
        paymentStatus: "PAID",
      });
    }

    // Best-effort status pull if API key present
    if (hasOzow() && process.env.OZOW_API_KEY) {
      try {
        const remote = await fetchOzowTransactionStatus(ref);
        const status = String(
          (remote as { status?: string; Status?: string })?.status ||
            (remote as { Status?: string })?.Status ||
            "",
        ).toLowerCase();
        if (status === "complete" || status === "completed") {
          const txId =
            (remote as { transactionId?: string; TransactionId?: string })
              ?.transactionId ||
            (remote as { TransactionId?: string })?.TransactionId ||
            null;
          await markBookingPaid({
            bookingId: booking.id,
            ozowReference: ref,
            ozowTransactionId: txId,
            mode: "ozow",
            provider: "ozow",
          });
          return NextResponse.json({
            ok: true,
            bookingId: booking.id,
            paymentStatus: "PAID",
          });
        }
      } catch {
        /* notify webhook is source of truth */
      }
    }

    return NextResponse.json({
      ok: true,
      bookingId: booking.id,
      paymentStatus: booking.paymentStatus,
      note: "Waiting for Ozow notify webhook if still PENDING",
    });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err) },
      { status: 500 },
    );
  }
}
