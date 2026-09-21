import { jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";
import { getAdminSession, requireAdminApi } from "@/lib/auth/admin";
import { enforceShared } from "@/lib/rate-limit-store";
import { reversePayout } from "@/lib/payouts";
import { transferVerdict } from "@/lib/paystack-transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Mark a payout as not having happened.
 *
 * The escape hatch, and the reason it has to exist: a PENDING transfer is not
 * payable again, so a payment the provider never resolves would leave a
 * merchant's money frozen with no way to release it. The sweep asks the provider
 * and settles what it can, but it deliberately refuses to guess about a transfer
 * the provider has no record of -- freeing money on a guess is how it gets paid
 * twice.
 *
 * So a person decides, and says why. A reason is required because this is the one
 * action here that makes money payable again on nothing but an assertion, and the
 * next person looking at that merchant's history needs to know who released it
 * and on what basis.
 *
 * It does not claw anything back. If the money did leave, reversing here makes
 * the platform pay it a second time, so the note is the only record of the
 * judgement that it did not.
 *
 * WHICH IS WHY IT ASKS FIRST. The operator is making a judgement about whether
 * money left, and the provider often simply knows. If it confirms a transfer is
 * live under this reference, releasing is not a judgement call any more -- it
 * is a second payment -- so this refuses and says what the provider said. If
 * the provider has no record, or cannot be reached, the hatch stays open: that
 * is the case it exists for, and a hatch that a provider outage can bolt shut
 * is not a hatch.
 */
async function _post(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);
  const operator = session.email || "operator";

  const limited = await enforceShared(req, "checkout", operator);
  if (limited) return limited;

  let body: { reference?: unknown; reason?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // null and [] are valid JSON: req.json() returns them and the catch
  // above never runs, so a property access on one is an uncaught TypeError.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  const reference = typeof body.reference === "string" ? body.reference.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (!reference) return jsonError("Which payment?", 400);
  if (reason.length < 10) {
    return jsonError(
      "Say why this payment did not happen, in at least 10 characters. It is kept on the account and makes the money payable again.",
      400,
    );
  }

  const payout = await prisma.payout.findUnique({
    where: { reference },
    select: { status: true, amountCents: true, rail: true },
  });
  if (!payout) return jsonError("That payment no longer exists.", 404);
  if (payout.status === "REVERSED") return jsonOk({ reversed: true, alreadyReversed: true });

  let providerWarning: string | null = null;
  if (payout.status === "PENDING" && payout.rail === "PAYSTACK_TRANSFER") {
    const verdict = await transferVerdict(reference);
    if (verdict.outcome === "sent") {
      const live = verdict.transfer.status.toLowerCase();
      /**
       * `success` is the one answer that takes the decision away, because it is
       * not a judgement any more: the money has gone, and releasing the row
       * would send it again. Such a row should not have been PENDING at all --
       * the sweep settles it to RECORDED -- so refusing here costs nothing an
       * operator legitimately needed.
       *
       * EVERYTHING ELSE IS STILL THEIRS. In particular `pending` is NOT
       * blocked, and that is the whole point of this route: a transfer the
       * provider reports as pending and never resolves is exactly the frozen
       * money this hatch exists to release. Blocking it would remove the
       * feature while appearing to make it safer. Same for `otp`, which cannot
       * advance until a person supplies the pin.
       *
       * So the provider's word is passed on as a warning rather than a veto.
       * The operator was making this call blind before; now they make it
       * knowing what the provider still holds.
       */
      if (live === "success") {
        return jsonError(
          "The provider has already completed this transfer, so the money has left. Releasing it would send it a second time. "
            + "Refresh to see it settle.",
          409,
          { providerStatus: verdict.transfer.status, transferCode: verdict.transfer.transferCode || null },
        );
      }
      providerWarning = live === "otp"
        ? "The provider is still holding this transfer for a one-time pin. Cancel it at the provider, or it can still be "
          + "completed and the money will go out on top of whatever you send next."
        : `The provider still reports this transfer as "${verdict.transfer.status}". If it completes after you release it, `
          + "the money will go out on top of whatever you send next. Cancel it at the provider to be sure.";
    }
  }

  const reversed = await reversePayout(reference, `Released by ${operator}: ${reason}`);
  if (!reversed) {
    // reversePayout only moves a RECORDED or PENDING row, so a false here means
    // something changed underneath this request.
    return jsonError("That payment changed while you were looking at it. Refresh and check its status.", 409);
  }
  return jsonOk({
    reversed: true,
    amountCents: payout.amountCents,
    ...(providerWarning ? { providerWarning } : {}),
  });
}

export const POST = observed("/api/admin/payouts/reverse", _post);
