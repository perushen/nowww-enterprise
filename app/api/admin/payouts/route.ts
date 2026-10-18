import type { Prisma } from "@prisma/client";
import { jsonCreated, jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";
import { AdvisoryLockBusy, withAdvisoryLock } from "@/lib/advisory-lock";
import { getAdminSession, requireAdminApi } from "@/lib/auth/admin";
import { enforceShared } from "@/lib/rate-limit-store";
import { paymentProvider, paystackMode, transfersConfigured } from "@/lib/env";
import {
  PayoutError, assertTransferOwnership, beginTransferPayout, owedToDriver, owedToMerchant,
  payoutRecipientFor, recordPayout, recordTransferCode, settleTransferPayout,
} from "@/lib/payouts";
import {
  TransfersUnavailable, initiateTransfer, payoutStatusFor, transferVerdict,
} from "@/lib/paystack-transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What the platform owes, and paying it.
 *
 * Two rails, and the choice is not a preference. A transfer is initiated here
 * and confirmed by the provider; a manual EFT is a person asserting that money
 * left their banking app. Both end as a Payout row, which is the only thing
 * `owedToMerchant` subtracts, so the balance is right either way and the rail is
 * recorded rather than inferred.
 *
 * Nothing here is reachable by an applicant: both verbs are behind the admin
 * guard, and a merchant reading their own earnings cannot write a payout.
 */

const ACTORS = ["MERCHANT", "DRIVER"] as const;
type Actor = (typeof ACTORS)[number];

/**
 * Why transfers are off, named variable by variable.
 *
 * Four environment variables decide this and a deployment with three of them set
 * behaves exactly like one with none, so "transfersAvailable: false" on its own
 * sends somebody to re-read a dashboard they have already read. This says which
 * one is missing.
 *
 * Deliberately behind the admin guard rather than on /api/health, which is
 * public. Whether a deployment can send money out is not something to announce
 * to anybody who can reach the internet, and no value is returned here either --
 * only whether each name is set to what it needs to be.
 */
function transferConfiguration() {
  const missing: string[] = [];
  if (paymentProvider() !== "paystack") missing.push("PAYMENT_PROVIDER must be paystack");
  if (paystackMode() === "unset") missing.push("PAYSTACK_SECRET_KEY is not set, or is not a Paystack key");
  if (paystackMode() === "live" && process.env.PAYSTACK_LIVE_ENABLED !== "true") {
    missing.push("the key is live but PAYSTACK_LIVE_ENABLED is not true");
  }
  if (process.env.PAYSTACK_TRANSFERS_ENABLED !== "true") {
    missing.push("PAYSTACK_TRANSFERS_ENABLED must be exactly true");
  }
  return {
    ready: transfersConfigured(),
    mode: paystackMode(),
    missing,
    // A saved variable does nothing until the deployment restarts. This is the
    // step people skip.
    hint: missing.length
      ? "Set these in the hosting project, then redeploy: a saved variable does not reach a running deployment."
      : null,
  };
}

/**
 * Whether a bank letter exists, without opening it.
 *
 * Only the time it arrived. The operator needs to know there is something to
 * read before they ask for a link, and asking for a link is what marks a
 * document as looked at -- so the existence check must not do that.
 */
const bankLetter = {
  documents: {
    where: { kind: "bank" },
    select: { uploadedAt: true },
    orderBy: { uploadedAt: "desc" as const },
    take: 1,
  },
} as const;

async function partiesOwed() {
  const [vendors, drivers] = await Promise.all([
    prisma.vendor.findMany({
      where: { approvalStatus: { in: ["APPROVED", "SUSPENDED"] } },
      select: { id: true, businessName: true, user: { select: { name: true, ...bankLetter } } },
      take: 200,
      orderBy: { businessName: "asc" },
    }),
    prisma.driver.findMany({
      where: { approvalStatus: { in: ["APPROVED", "SUSPENDED"] } },
      select: { id: true, user: { select: { name: true, ...bankLetter } } },
      take: 200,
    }),
  ]);

  const merchants = await Promise.all(
    vendors.map(async (vendor) => ({
      actor: "MERCHANT" as const,
      id: vendor.id,
      name: vendor.businessName,
      contact: vendor.user?.name ?? null,
      balance: await owedToMerchant(vendor.id),
      account: await payoutRecipientFor({ vendorId: vendor.id }),
      bankLetterAt: vendor.user?.documents?.[0]?.uploadedAt ?? null,
    })),
  );
  const generals = await Promise.all(
    drivers.map(async (driver) => ({
      actor: "DRIVER" as const,
      id: driver.id,
      name: driver.user?.name ?? "General",
      contact: null,
      balance: await owedToDriver(driver.id),
      account: await payoutRecipientFor({ driverId: driver.id }),
      bankLetterAt: driver.user?.documents?.[0]?.uploadedAt ?? null,
    })),
  );

  // Only parties with money in play. A list of every approved merchant at zero
  // is a list nobody reads, and the ones that matter get lost in it.
  return [...merchants, ...generals].filter(
    (row) => row.balance.owedCents !== 0 || row.balance.inFlightCents !== 0 || row.balance.paidCents !== 0,
  );
}

async function _get(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  const parties = await partiesOwed();
  const recent = await prisma.payout.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true, recipient: true, vendorId: true, driverId: true, amountCents: true,
      currency: true, reference: true, status: true, rail: true, paidAt: true,
      note: true, recordedById: true,
    },
  });

  return jsonOk({
    parties,
    recent,
    /**
     * Whether this deployment may send a transfer. False means the screen offers
     * recording a manual EFT only, which is not a degraded mode: it is the rail
     * that works without the provider having enabled anything.
     */
    transfersAvailable: transfersConfigured(),
    /** Which variable is missing, when transfers are not available. */
    transferConfiguration: transferConfiguration(),
    notice:
      "A recorded payout is a statement that money left. Nothing in this platform can confirm a manual EFT; a transfer is confirmed by the provider.",
  });
}

/**
 * Pay somebody.
 *
 * `rail: "TRANSFER"` writes the PENDING row first and only then asks the
 * provider, because a transfer initiated with no local record is money that left
 * with nothing pointing at it. If the provider refuses, the row is reversed
 * immediately with the reason, so a failed attempt never sits in flight blocking
 * the next one.
 */
async function _post(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);
  const operator = session.email || "operator";

  const limited = await enforceShared(req, "checkout", operator);
  if (limited) return limited;

  let body: {
    actor?: string; id?: string; amountCents?: unknown; rail?: string;
    reference?: string; note?: string;
  };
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

  const actor = String(body.actor || "").toUpperCase() as Actor;
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const rail = String(body.rail || "MANUAL").toUpperCase();
  const amountCents = body.amountCents;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";

  if (!ACTORS.includes(actor) || !id) return jsonError("Provide actor MERCHANT or DRIVER and an id.", 400);
  if (!Number.isInteger(amountCents) || (amountCents as number) <= 0) {
    return jsonError("A payout must be a whole number of cents above zero.", 400);
  }

  const party = actor === "MERCHANT"
    ? await prisma.vendor.findUnique({ where: { id }, select: { id: true, businessName: true } })
    : await prisma.driver.findUnique({ where: { id }, select: { id: true } });
  if (!party) return jsonError("That account no longer exists.", 404);

  const where = actor === "MERCHANT" ? { vendorId: id } : { driverId: id };
  const readBalance = (tx?: Prisma.TransactionClient) => (actor === "MERCHANT" ? owedToMerchant(id, tx) : owedToDriver(id, tx));
  const notReady = (balance: Awaited<ReturnType<typeof readBalance>>) =>
    jsonError(
      `Only ${(balance.readyCents / 100).toFixed(2)} is ready to pay. Money still in progress or already moving cannot be sent.`,
      409,
      { readyCents: balance.readyCents, inFlightCents: balance.inFlightCents, unsettledCents: balance.unsettledCents },
    );

  // Paying more than is ready is how an operator sends money for an order that
  // has not been delivered, or sends the same money twice. The screen shows the
  // number; this refuses regardless of what the screen showed.
  //
  // This first read only answers the common case early. It is NOT what makes
  // the rule true: two requests (two operators, or a double submit under two
  // bank references) can both read the same balance before either writes, and
  // both pass. The re-read below, under a per-party lock, is the enforcement.
  const balance = await readBalance();
  if ((amountCents as number) > balance.readyCents) return notReady(balance);

  /**
   * Re-check and write under one lock per party, on BOTH rails, so a manual EFT
   * and a transfer for the same merchant cannot race each other either. The
   * second request waits here, then reads a balance that already includes the
   * first one's payout (RECORDED or PENDING) and is refused if it no longer fits.
   */
  const payoutLock = `payout:${actor === "MERCHANT" ? "vendor" : "driver"}:${id}`;
  const underLock = async <T>(write: (tx: Prisma.TransactionClient) => Promise<T>) => {
    try {
      return await withAdvisoryLock(payoutLock, async tx => {
        const fresh = await readBalance(tx);
        if ((amountCents as number) > fresh.readyCents) return { ok: false as const, refused: notReady(fresh) };
        return { ok: true as const, written: await write(tx) };
      });
    } catch (err) {
      if (!(err instanceof AdvisoryLockBusy)) throw err;
      // Nothing was written by this request. Saying "try again" outright would
      // invite a second payment; the operator should look first.
      return {
        ok: false as const,
        refused: jsonError(
          "Another payout to this account is being recorded right now. Refresh and check what is still owed before trying again.",
          409,
        ),
      };
    }
  };

  if (rail === "MANUAL") {
    const reference = typeof body.reference === "string" ? body.reference.trim() : "";
    if (!reference) return jsonError("A manual payout needs the bank reference it was made under.", 400);
    try {
      const outcome = await underLock(tx => recordPayout({
        recipient: actor, ...where, amountCents: amountCents as number,
        reference, recordedById: operator, note: note || undefined,
      }, tx));
      if (!outcome.ok) return outcome.refused;
      return jsonCreated({ payout: outcome.written, rail: "MANUAL" });
    } catch (err) {
      if (err instanceof PayoutError) return jsonError(err.message, 400);
      throw err;
    }
  }

  if (rail !== "TRANSFER") return jsonError("Pay by MANUAL or TRANSFER.", 400);
  if (!transfersConfigured()) {
    return jsonError("Transfers are not enabled on this deployment. Record the EFT you made instead.", 503);
  }

  const account = await payoutRecipientFor(where);
  if (!account) {
    return jsonError("This account has no bank details yet. Add them from the applicant's bank letter first.", 409);
  }

  // Only the PENDING row is written under the lock. The provider call happens
  // after it is released: the row already counts as in flight, so the balance
  // the next request reads is right without holding a lock across a network call.
  let pending;
  try {
    const outcome = await underLock(tx => beginTransferPayout({
      recipient: actor, ...where, amountCents: amountCents as number,
      recipientCode: account.recipientCode, recordedById: operator, note: note || undefined,
    }, tx));
    if (!outcome.ok) return outcome.refused;
    pending = outcome.written;
  } catch (err) {
    if (err instanceof PayoutError) return jsonError(err.message, 409);
    throw err;
  }

  try {
    const outcome = await initiateTransfer({
      recipientCode: account.recipientCode,
      amountCents: pending.amountCents,
      reference: pending.reference,
      reason: actor === "MERCHANT" ? "nowww merchant payout" : "nowww General payout",
    });
    await assertTransferOwnership(pending.reference, { reference: outcome.reference, amountCents: outcome.amountCents, currency: outcome.currency, transferCode: outcome.transferCode, providerStatus: outcome.status });
    const status = payoutStatusFor(outcome.status);
    // Kept whatever the status, so a transfer waiting for a pin can still be
    // found in the provider's dashboard and finished from here.
    if (outcome.transferCode) await recordTransferCode(pending.reference, outcome.transferCode);
    if (status !== "PENDING") {
      await settleTransferPayout({
        reference: pending.reference, status,
        transferCode: outcome.transferCode,
        note: status === "REVERSED" ? `Provider reported ${outcome.status}` : null,
        verified: { reference: outcome.reference, amountCents: outcome.amountCents, currency: outcome.currency, transferCode: outcome.transferCode, providerStatus: outcome.status },
      });
    }
    return jsonCreated({
      payout: { ...pending, status: status === "PENDING" ? "PENDING" : status },
      rail: "TRANSFER",
      providerStatus: outcome.status,
      /**
       * Said plainly rather than shown as "pending". An account with Transfers
       * OTP switched on cannot be paid from a server, and the remedy is a setting
       * in the provider's dashboard, not a retry.
       */
      needsProviderOtp: outcome.status === "otp",
    });
  } catch (err) {
    /**
     * Whether the money moved is now an open question, and the error cannot
     * answer it: a refusal, a 502 and the 15-second timeout all arrive here
     * looking the same, and a timeout can mean the transfer was accepted and
     * the reply lost. An earlier version reversed the row on all three, which
     * freed the balance, released the one-at-a-time guard, and let the retry go
     * out under a NEW reference -- past the provider's own de-duplication.
     *
     * So ask the provider what it holds under our reference before touching the
     * row. `transferVerdict` reverses nothing; it only reports.
     */
    const verdict = await transferVerdict(pending.reference, err);

    if (verdict.outcome === "sent") {
      // It went. The row stays, and the provider's own answer settles it.
      try {
        await assertTransferOwnership(pending.reference, { reference: verdict.transfer.reference, amountCents: verdict.transfer.amountCents, currency: verdict.transfer.currency, transferCode: verdict.transfer.transferCode, providerStatus: verdict.transfer.status });
      } catch (mismatch) {
        if (!(mismatch instanceof PayoutError)) throw mismatch;
        return jsonError("The provider response does not match this payout. It remains held for operator review.", 502);
      }
      const status = payoutStatusFor(verdict.transfer.status);
      if (verdict.transfer.transferCode) {
        await recordTransferCode(pending.reference, verdict.transfer.transferCode);
      }
      if (status !== "PENDING") {
        await settleTransferPayout({
          reference: pending.reference, status,
          transferCode: verdict.transfer.transferCode,
          note: status === "REVERSED" ? `Provider reported ${verdict.transfer.status}` : null,
          verified: { reference: verdict.transfer.reference, amountCents: verdict.transfer.amountCents, currency: verdict.transfer.currency, transferCode: verdict.transfer.transferCode, providerStatus: verdict.transfer.status },
        });
      }
      return jsonCreated({
        payout: { ...pending, status },
        rail: "TRANSFER",
        providerStatus: verdict.transfer.status,
        needsProviderOtp: verdict.transfer.status === "otp",
        /** The initiation call failed; the transfer itself did not. */
        recoveredAfterFailedResponse: true,
      });
    }

    if (verdict.outcome === "never-sent") {
      await settleTransferPayout({
        reference: pending.reference, status: "REVERSED",
        note: "The provider has no transfer under this reference. Nothing was sent.",
      });
      if (err instanceof TransfersUnavailable) return jsonError(err.message, err.status);
      return jsonError("The payment provider refused that transfer. Nothing was sent.", 502);
    }

    /**
     * Unknown, so the row stays PENDING on purpose. It blocks further payment to
     * this account, which is the point: until the webhook or a verification
     * settles it, sending again could be sending twice.
     */
    return jsonError(
      "We could not confirm whether that payment went out, so it is being held as in progress. "
        + "Nothing more can be sent to this account until it settles. Do not retry -- "
        + "check the provider for this reference first.",
      502,
      { reference: pending.reference, unresolved: true, reason: verdict.reason },
    );
  }
}

export const GET = observed("/api/admin/payouts", _get);
export const POST = observed("/api/admin/payouts", _post);
