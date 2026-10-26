import "server-only";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { PaymentPayloadV2Schema, PaymentRequiredV2Schema } from "@x402/core/schemas";
import { prisma } from "@/lib/prisma";
import { recordBookingEvent } from "@/lib/booking-events";
import { ownedPaymentProvider } from "@/lib/payment-provider-routing";
import { x402Digest, canonicalX402 } from "@/lib/x402-protocol";
import { freezeNowwwTreasuryTerms } from "@/lib/x402-mainnet-treasury";
import { fetchApprovedTreasuryQuote } from "@/lib/x402-mainnet-fx-reference";
import { inspectX402MainnetReadiness, X402_MAINNET_NETWORK, X402_MAINNET_USDC } from "@/lib/x402-mainnet-readiness";
import { validateMainnetAuthorization, type MainnetAuthorization } from "@/lib/x402-mainnet-authorization";
import { findOriginalBaseUSDCSettlementByNonce, inspectBaseUSDCReceipt } from "@/lib/x402-mainnet-rpc";
import {
  facilitatorSettings, assertSupportedProductionRail, settleProductionAuthorization,
} from "@/lib/x402-mainnet-facilitator";
import { recordMainnetLifecycleEvent } from "@/lib/x402-mainnet-persistence";
import { assertTreasuryWalletAttestation } from "@/lib/x402-mainnet-wallet-attestation";

export class MainnetCheckoutError extends Error {
  constructor(message: string, public readonly status = 409) { super(message); this.name = "MainnetCheckoutError"; }
}
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const address = /^0x[0-9a-fA-F]{40}$/;
const hash = /^0x[0-9a-fA-F]{64}$/;
const money = (b: { totalCents: number | null; total: number }) => b.totalCents ?? Math.round(b.total * 100);
async function refuseIfNotApproved() {
  const state = inspectX402MainnetReadiness();
  if (!state.ready) throw new MainnetCheckoutError("Mainnet checkout has not passed financial, wallet and technical release approval.", 503);
  await assertTreasuryWalletAttestation();
}
function immutableTerms(intent: { terms: unknown; termsDigest: string; amountAtomic: string; receiver: string; nonce: string; asset: string; amountCents: number; network: string }) {
  if (!obj(intent.terms)) throw new MainnetCheckoutError("Original payment terms need reconciliation.");
  const t = intent.terms;
  if (x402Digest(t) !== intent.termsDigest || t.amount !== intent.amountAtomic ||
      t.nonce !== intent.nonce || t.payTo !== intent.receiver || t.amountCents !== intent.amountCents ||
      t.network !== X402_MAINNET_NETWORK || t.asset !== X402_MAINNET_USDC ||
      !obj(t.required) || !obj(t.requirements))
    throw new MainnetCheckoutError("Original payment terms changed; payment requires review.");
  return t;
}
export async function getMainnetCheckout(bookingId: string, userId: string) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, select: { userId: true, paymentStatus: true, paymentProvider: true } });
  if (!booking || booking.userId !== userId) throw new MainnetCheckoutError("Order unavailable.", 404);
  let intent = await prisma.x402MainnetIntent.findUnique({ where: { bookingId } });
  if (intent && intent.userId !== userId) throw new MainnetCheckoutError("Order unavailable.", 404);
  // A status read may independently inspect an already-broadcast transaction,
  // but NEVER calls /settle, asks for another signature or retries a transfer.
  // It remains safe to finish previously received money if the payment switch
  // is subsequently disabled. A confirmed transfer must not be stranded.
  if (intent && intent.transaction && (intent.status === "UNKNOWN" || intent.status === "SETTLED")) {
    try { await reconcileMainnetTransaction(intent.id, intent.transaction); }
    catch { /* Preserve original status for staff reconciliation. */ }
    intent = await prisma.x402MainnetIntent.findUnique({ where: { bookingId } });
  }
  const terms = intent ? immutableTerms(intent) : null;
  return {
    bookingId, bookingStatus: booking.paymentStatus, provider: booking.paymentProvider,
    available: inspectX402MainnetReadiness().ready,
    attempt: intent ? {
      id: intent.id, status: intent.status, amountCents: intent.amountCents, nonce: intent.nonce,
      amountAtomic: intent.amountAtomic, receiver: intent.receiver,
      network: intent.network, asset: intent.asset, expiresAt: intent.expiresAt.toISOString(),
      transaction: intent.transaction,
      required: terms?.required, requirements: terms?.requirements,
    } : null,
  };
}
/** Validates merchant, provider ownership and FX before ever asking for a signature. */
export async function prepareMainnetCheckout(bookingId: string, userId: string, origin: string) {
  await refuseIfNotApproved();
  const expectedOrigin = new URL(process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "").origin;
  if (origin !== expectedOrigin || !origin.startsWith("https://"))
    throw new MainnetCheckoutError("Unapproved checkout origin.");
  const config = facilitatorSettings();
  await assertSupportedProductionRail(config);
  const quote = await fetchApprovedTreasuryQuote();
  const receiver = process.env.NOWWW_X402_MAINNET_PAY_TO || "";
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
    const b = await tx.booking.findUnique({
      where: { id: bookingId },
      include: { vendor: true, paystackAttempt: { select: { id: true } } },
    });
    if (!b || b.userId !== userId) throw new MainnetCheckoutError("Order unavailable.", 404);
    const prior = await tx.x402MainnetIntent.findUnique({ where: { bookingId } });
    if (prior) {
      if (prior.userId !== userId || b.paymentProvider !== "x402-mainnet")
        throw new MainnetCheckoutError("This payment belongs to a different provider.");
      return;
    }
    if (b.paymentStatus === "PAID" || b.paymentStatus === "REFUNDED" ||
        ["CANCELLED", "COMPLETED"].includes(b.status) ||
        b.stripeSessionId || b.stripePaymentIntentId || b.paystackAttempt ||
        ownedPaymentProvider(b) !== null ||
        b.currency.toUpperCase() !== "ZAR" ||
        b.vendorId && (!b.vendor || b.vendor.approvalStatus !== "APPROVED" || b.vendor.proposalOnly))
      throw new MainnetCheckoutError("Order is not eligible for a new mainnet payment.");
    const total = money(b), charged = total - b.creditAppliedCents;
    const frozen = freezeNowwwTreasuryTerms({
      amountCents: charged, receiver, verifiedTreasuryReceiver: receiver, quote,
    });
    const nonce = `0x${randomBytes(32).toString("hex")}`;
    const expiresAt = new Date(Math.min(Date.now() + 45_000, Date.parse(quote.expiresAt)));
    const timeout = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
    if (timeout < 25) throw new MainnetCheckoutError("Independent USDC quote has too little signing time remaining. Refresh before approving a transfer.");
    const requirements: PaymentRequirements = {
      scheme: "exact", network: X402_MAINNET_NETWORK, amount: frozen.amountAtomic,
      asset: X402_MAINNET_USDC, payTo: receiver, maxTimeoutSeconds: timeout,
      extra: { name: "USD Coin", version: "2", assetTransferMethod: "eip3009", paymentFlow: "upfront" },
    };
    const required = PaymentRequiredV2Schema.parse({
      x402Version: 2, resource: {
        url: origin + "/api/checkout/x402/mainnet?bookingId=" + encodeURIComponent(bookingId),
        description: "NOWWW merchant payment, Base USDC", mimeType: "application/json",
      }, accepts: [requirements],
    });
    const terms = { network: X402_MAINNET_NETWORK, asset: X402_MAINNET_USDC,
      payTo: receiver, amount: frozen.amountAtomic, nonce, amountCents: charged,
      required, requirements, quote };
    const claimed = await tx.booking.updateMany({
      where: {
        id: bookingId, userId, paymentProvider: null, paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] },
        stripeSessionId: null, stripePaymentIntentId: null, totalCents: b.totalCents,
        creditAppliedCents: b.creditAppliedCents,
      },
      data: { paymentProvider: "x402-mainnet", paymentStatus: "PENDING" },
    });
    if (!claimed.count) throw new MainnetCheckoutError("Order changed. Check original payment.");
    const intent = await tx.x402MainnetIntent.create({ data: {
      bookingId, userId, network: X402_MAINNET_NETWORK, asset: X402_MAINNET_USDC,
      receiver, nonce, amountAtomic: frozen.amountAtomic,
      amountCents: charged, totalCents: total, creditCents: b.creditAppliedCents,
      quoteSource: quote.source, quoteObservedAt: new Date(quote.observedAt),
      quoteExpiresAt: new Date(quote.expiresAt), terms: terms as unknown as Prisma.InputJsonValue,
      termsDigest: x402Digest(terms), expiresAt,
    } });
    await tx.x402MainnetEvent.create({
      data: { intentId: intent.id, eventKey: "mainnet:init:" + intent.id,
        toState: "PREPARED", actor: "CUSTOMER" },
    });
    await recordBookingEvent({ bookingId, event: "PAYMENT_INITIATED", actorType: "CUSTOMER",
      actorId: userId, metadata: { provider: "x402-mainnet", currency: "ZAR", amountCents: charged } }, tx);
  }, { maxWait: 10_000, timeout: 15_000 });
  return getMainnetCheckout(bookingId, userId);
}
function validatedPayload(rawHeader: string, terms: Record<string, unknown>): PaymentPayload {
  if (rawHeader.length > 12000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(rawHeader))
    throw new MainnetCheckoutError("Malformed payment signature.");
  let data: unknown;
  try { data = JSON.parse(Buffer.from(rawHeader, "base64").toString("utf8")); }
  catch { throw new MainnetCheckoutError("Malformed payment signature."); }
  const payment = PaymentPayloadV2Schema.parse(data) as PaymentPayload;
  if (payment.x402Version !== 2 || canonicalX402(payment.resource) !== canonicalX402((terms.required as {resource: unknown}).resource) ||
      canonicalX402(payment.accepted) !== canonicalX402(terms.requirements) ||
      payment.extensions && Object.keys(payment.extensions).length > 0)
    throw new MainnetCheckoutError("Signed payment differs from reviewed terms.");
  return payment;
}
export async function submitMainnetCheckout(bookingId: string, userId: string, proofHeader: string) {
  await refuseIfNotApproved();
  const config = facilitatorSettings();
  const intent = await prisma.x402MainnetIntent.findUnique({ where: { bookingId } });
  if (!intent || intent.userId !== userId || intent.status !== "PREPARED" ||
      intent.expiresAt.getTime() <= Date.now() || intent.proofDigest)
    throw new MainnetCheckoutError("Read the original payment status. Do not sign another transaction.");
  const terms = immutableTerms(intent);
  const payload = validatedPayload(proofHeader, terms);
  const data = payload.payload;
  if (!obj(data) || !obj(data.authorization) || typeof data.signature !== "string")
    throw new MainnetCheckoutError("Missing wallet authorization.");
  const a = data.authorization as unknown as MainnetAuthorization;
  if (typeof a.from !== "string" || !address.test(a.from)) throw new MainnetCheckoutError("Invalid payer address.");
  const payer = a.from.toLowerCase();
  await validateMainnetAuthorization({
    bookingId, amountAtomic: BigInt(intent.amountAtomic), recipient: intent.receiver,
    payer, chainId: 8453, token: X402_MAINNET_USDC, authorizationNonce: intent.nonce,
  }, a, data.signature, BigInt(Math.floor(intent.expiresAt.getTime() / 1000)));
  const digest = x402Digest(payload);
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "X402MainnetIntent" WHERE "id" = ${intent.id} FOR UPDATE`;
    const original = await tx.x402MainnetIntent.findUnique({ where: { id: intent.id } });
    if (!original || original.status !== "PREPARED" || original.proofDigest ||
        original.expiresAt <= new Date() || original.termsDigest !== intent.termsDigest)
      throw new MainnetCheckoutError("The signed attempt changed. Check its original status.");
    await tx.x402MainnetIntent.update({
      where: { id: intent.id }, data: { status: "VERIFYING", payer, proofDigest: digest },
    });
    await tx.x402MainnetEvent.create({
      data: { intentId: intent.id, eventKey: "mainnet:proof:" + intent.id,
        fromState: "PREPARED", toState: "VERIFYING", actor: "CUSTOMER" },
    });
  });
  const x = { payload, requirements: terms.requirements as PaymentRequirements };
  // x402 v2 "upfront" commits via settle -> resource. A separate
  // facilitator /verify call is NOT part of this flow. Wallet signature and
  // the immutable EIP-3009 intent have already been checked locally.
  // Preserve UNKNOWN after any uncertain external call; never replay a
  // signed transfer because a network response was lost.
  try {
    await assertSupportedProductionRail(config);
  } catch {
    await recordMainnetLifecycleEvent({
      intentId: intent.id, eventKey: "mainnet:capabilities-unknown:" + intent.id,
      expectedState: "VERIFYING", nextState: "UNKNOWN", source: "verification",
      confirmedReceipt: false, actor: "SYSTEM",
    });
    throw new MainnetCheckoutError("Facilitator capabilities unavailable. Reconcile the original signed attempt.", 503);
  }
  await recordMainnetLifecycleEvent({
    intentId: intent.id, eventKey: "mainnet:settling:" + intent.id,
    expectedState: "VERIFYING", nextState: "SETTLING", source: "verification",
    confirmedReceipt: false, actor: "SYSTEM",
  });
  let hash: string;
  try {
    const result = await settleProductionAuthorization(config, x, payer);
    hash = result.transaction;
  } catch {
    await recordMainnetLifecycleEvent({
      intentId: intent.id, eventKey: "mainnet:settle-unknown:" + intent.id,
      expectedState: "SETTLING", nextState: "UNKNOWN", source: "settlement",
      confirmedReceipt: false, actor: "SYSTEM",
    });
    throw new MainnetCheckoutError("Mainnet settlement outcome is unknown. Do not submit another payment.", 503);
  }
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "X402MainnetIntent" WHERE "id" = ${intent.id} FOR UPDATE`;
    const original = await tx.x402MainnetIntent.findUnique({ where: { id: intent.id } });
    if (!original || original.status !== "SETTLING" || original.transaction && original.transaction !== hash)
      throw new MainnetCheckoutError("Original attempt needs reconciliation.");
    await tx.x402MainnetIntent.update({ where: { id: intent.id }, data: { status: "UNKNOWN", transaction: hash } });
    await tx.x402MainnetEvent.create({ data: {
      intentId: intent.id, eventKey: "mainnet:broadcast:" + intent.id,
      fromState: "SETTLING", toState: "UNKNOWN", actor: "FACILITATOR",
      evidence: { transaction: hash },
    } });
  });
  await reconcileMainnetTransaction(intent.id, hash);
  return getMainnetCheckout(bookingId, userId);
}
/** Read-only chain receipt checked before atomic payment+ledger posting. */
export async function reconcileMainnetTransaction(intentId: string, transaction: string) {
  if (!hash.test(transaction)) return false;
  const i = await prisma.x402MainnetIntent.findUnique({ where: { id: intentId } });
  if (!i || !i.payer || !i.proofDigest || i.transaction?.toLowerCase() !== transaction.toLowerCase() ||
      !["UNKNOWN", "SETTLED", "PAID"].includes(i.status)) return false;
  if (i.status === "PAID") return true;
  if (i.status === "UNKNOWN") {
    const rpc = process.env.NOWWW_X402_MAINNET_RPC_URL ?? "";
    const assessment = await inspectBaseUSDCReceipt({
      bookingId: i.bookingId, amountAtomic: BigInt(i.amountAtomic),
      payer: i.payer, recipient: i.receiver, chainId: 8453,
      token: X402_MAINNET_USDC, authorizationNonce: i.nonce,
    }, transaction, rpc);
    if (assessment.result !== "MATCHED") return false;
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "X402MainnetIntent" WHERE "id" = ${intentId} FOR UPDATE`;
      const locked = await tx.x402MainnetIntent.findUnique({ where: { id: intentId } });
      if (!locked || locked.status !== "UNKNOWN" || locked.transaction !== transaction ||
          locked.proofDigest !== i.proofDigest || locked.payer !== i.payer)
        throw new MainnetCheckoutError("Original settlement changed; read the saved payment.");
      await tx.x402MainnetIntent.update({
        where: { id: intentId },
        data: { status: "SETTLED", settlementReceipt: {
          transaction, network: X402_MAINNET_NETWORK, payer: i.payer,
          amount: i.amountAtomic, independentlyVerified: true,
          blockNumber: assessment.blockNumber.toString(),
        } },
      });
      await tx.x402MainnetEvent.create({ data: {
        intentId, eventKey: "mainnet:verified:" + intentId, fromState: "UNKNOWN",
        toState: "SETTLED", actor: "RECONCILIATION",
        evidence: { transaction, blockNumber: assessment.blockNumber.toString() },
      } });
    });
  }
  const { markBookingPaid } = await import("@/lib/payments");
  await markBookingPaid({ bookingId: i.bookingId, mode: "x402-mainnet", provider: "x402-mainnet",
    chargedCents: i.amountCents, x402MainnetSettlement: { intentId, transaction } });
  return true;
}

/**
 * Operator-controlled recovery of a confirmed USDC transfer whose facilitator
 * response was lost before we obtained a transaction hash. Only look for the
 * original payer/nonce and exact amount in official token events.
 * If the evidence is missing/uncertain, no payment status is promoted.
 */
export async function recoverMainnetSettlementWithoutHash(intentId: string): Promise<boolean> {
  const intent = await prisma.x402MainnetIntent.findUnique({ where: { id: intentId } });
  if (!intent || !["UNKNOWN", "SETTLING"].includes(intent.status) ||
      intent.transaction || !intent.proofDigest || !intent.payer) return false;
  const original = {
    bookingId: intent.bookingId, amountAtomic: BigInt(intent.amountAtomic),
    payer: intent.payer, recipient: intent.receiver,
    chainId: 8453 as const, token: X402_MAINNET_USDC,
    authorizationNonce: intent.nonce,
  };
  const result = await findOriginalBaseUSDCSettlementByNonce(
    original, process.env.NOWWW_X402_MAINNET_RPC_URL || "",
  );
  if (result.result !== "MATCHED") return false;
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "X402MainnetIntent" WHERE "id" = ${intentId} FOR UPDATE`;
    const locked = await tx.x402MainnetIntent.findUnique({ where: { id: intentId } });
    if (!locked || !["UNKNOWN", "SETTLING"].includes(locked.status) ||
        locked.transaction || locked.payer !== intent.payer ||
        locked.proofDigest !== intent.proofDigest || locked.nonce !== intent.nonce)
      throw new MainnetCheckoutError("The original payment changed during chain recovery.");
    await tx.x402MainnetIntent.update({
      where: { id: intentId },
      data: { status: "UNKNOWN", transaction: result.transactionHash },
    });
    await tx.x402MainnetEvent.create({
      data: { intentId, eventKey: "mainnet:nonce-recovered:" + intentId,
        fromState: locked.status, toState: "UNKNOWN", actor: "RECONCILIATION",
        evidence: { transaction: result.transactionHash, source: "Base USDC AuthorizationUsed" },
      },
    });
  }, { maxWait: 10_000, timeout: 15_000 });
  return reconcileMainnetTransaction(intentId, result.transactionHash);
}

/**
 * x402 v2 PAYMENT-RESPONSE may be emitted only AFTER the exact original
 * receipt and booking ledger are both committed. No pending/unknown payment
 * may be represented as successful settlement to a protocol client.
 */
export async function getVerifiedMainnetResponse(bookingId: string, userId: string):
  Promise<{ success: true; network: typeof X402_MAINNET_NETWORK; transaction: string; payer: string } | null> {
  const intent = await prisma.x402MainnetIntent.findUnique({
    where: { bookingId },
    include: { booking: { select: { userId: true, paymentProvider: true, paymentStatus: true } } },
  });
  if (!intent || intent.userId !== userId || intent.booking.userId !== userId ||
      intent.status !== "PAID" || intent.booking.paymentProvider !== "x402-mainnet" ||
      intent.booking.paymentStatus !== "PAID" || !intent.transaction || !intent.payer)
    return null;
  const receipt = intent.settlementReceipt;
  if (!obj(receipt) || receipt.independentlyVerified !== true ||
      receipt.transaction !== intent.transaction ||
      receipt.network !== X402_MAINNET_NETWORK || receipt.amount !== intent.amountAtomic ||
      typeof receipt.payer !== "string" ||
      receipt.payer.toLowerCase() !== intent.payer.toLowerCase())
    return null;
  const settledEvent = await prisma.paymentEvent.findUnique({
    where: { providerEventId: "x402-mainnet:settled:" + intent.transaction },
  });
  if (!settledEvent || settledEvent.bookingId !== bookingId ||
      settledEvent.amountCents !== intent.amountCents ||
      settledEvent.status !== "PROCESSED")
    return null;
  return {
    success: true, network: X402_MAINNET_NETWORK,
    transaction: intent.transaction, payer: intent.payer,
  };
}
