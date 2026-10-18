import { jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";
import { getAdminSession, requireAdminApi } from "@/lib/auth/admin";
import { enforceShared } from "@/lib/rate-limit-store";
import { transfersConfigured } from "@/lib/env";
import { assertTransferOwnership, settleTransferPayout } from "@/lib/payouts";
import { TransfersUnavailable, finalizeTransfer, payoutStatusFor, resendTransferOtp } from "@/lib/paystack-transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Finish a transfer the provider is holding for a one-time pin.
 *
 * Keeping Transfers OTP switched on is a deliberate defence: it means the secret
 * key alone cannot empty the balance, because each payment needs a pin sent to a
 * phone the key does not have. That is worth keeping, so the flow is supported
 * here rather than leaving an operator to finish payments in somebody else's
 * dashboard.
 *
 * THE PIN IS NEVER STORED AND NEVER LOGGED. It is the second factor; keeping it
 * anywhere near the first would make it one factor wearing two hats. It is read
 * from the body, passed to the provider, and forgotten.
 */
async function _post(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);

  // Tighter than a payout: guessing a four-digit pin is exactly the thing an
  // unbounded endpoint makes possible.
  const limited = await enforceShared(req, "support", session.email || "operator");
  if (limited) return limited;

  if (!transfersConfigured()) return jsonError("Transfers are not enabled on this deployment.", 503);

  let body: { reference?: unknown; otp?: unknown; resend?: unknown };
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
  if (!reference) return jsonError("Which payment?", 400);

  const payout = await prisma.payout.findUnique({
    where: { reference },
    select: { reference: true, status: true, transferCode: true, amountCents: true },
  });
  if (!payout) return jsonError("That payment no longer exists.", 404);
  if (payout.status !== "PENDING") {
    return jsonError("That payment has already been settled. Nothing was sent.", 409);
  }
  if (!payout.transferCode) {
    return jsonError("The provider gave no handle for that payment. Check it in the provider's dashboard.", 409);
  }

  if (body.resend === true) {
    try {
      await resendTransferOtp(payout.transferCode);
      return jsonOk({ resent: true });
    } catch (err) {
      if (err instanceof TransfersUnavailable) return jsonError(err.message, err.status);
      return jsonError("The provider would not send another pin. Try again shortly.", 502);
    }
  }

  const otp = typeof body.otp === "string" ? body.otp.trim() : "";
  if (!/^[0-9]{4,10}$/.test(otp)) return jsonError("A one-time pin is 4 to 10 digits.", 400);

  try {
    const outcome = await finalizeTransfer(payout.transferCode, otp);
    const verified = { reference: outcome.reference, amountCents: outcome.amountCents, currency: outcome.currency, transferCode: outcome.transferCode, providerStatus: outcome.status };
    await assertTransferOwnership(payout.reference, verified);
    const status = payoutStatusFor(outcome.status);
    if (status !== "PENDING") {
      await settleTransferPayout({
        reference: payout.reference,
        status,
        transferCode: outcome.transferCode || payout.transferCode,
        note: status === "REVERSED" ? `Provider reported ${outcome.status}` : null,
        verified,
      });
    }
    return jsonOk({ status, providerStatus: outcome.status });
  } catch (err) {
    if (err instanceof TransfersUnavailable) return jsonError(err.message, err.status);
    // The payout stays PENDING: a refused pin is not a refused payment, and
    // writing it off would let the same money be sent a second time.
    return jsonError("That pin was not accepted. Check it and try again, or send a new one.", 502);
  }
}

export const POST = observed("/api/admin/payouts/finalize", _post);
