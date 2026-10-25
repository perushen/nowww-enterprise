/**
 * NOWWW-controlled wallet: freeze exact ZAR debt before asking a buyer to sign.
 * Conversion uses a verified provider quote with a positive integer rational
 * expressing USDC atomic units per ZAR cent. No exchange-rate API or value
 * supplied by a browser may be passed as the trusted quote.
 */
import { X402_MAINNET_NETWORK, X402_MAINNET_USDC } from "./x402-mainnet-readiness";

export type TreasuryQuote = Readonly<{
  source: string;
  observedAt: string;
  expiresAt: string;
  atomicNumerator: string;
  zarCentDenominator: string;
  feedVerified: boolean;
}>;
export type TreasuryPaymentTerms = Readonly<{
  network: typeof X402_MAINNET_NETWORK;
  asset: typeof X402_MAINNET_USDC;
  payTo: string;
  amountAtomic: string;
  amountCents: number;
  quote: TreasuryQuote;
}>;
const addr = /^0x[0-9a-fA-F]{40}$/;
const positive = /^[1-9][0-9]{0,29}$/;
export function freezeNowwwTreasuryTerms(input: {
  amountCents: number;
  receiver: string;
  verifiedTreasuryReceiver: string;
  quote: TreasuryQuote;
  now?: Date;
}): TreasuryPaymentTerms {
  const now = input.now ?? new Date();
  const q = input.quote;
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 100 ||
      input.amountCents > 10_000_000 || !addr.test(input.receiver) ||
      /^0x0{40}$/i.test(input.receiver) || !addr.test(input.verifiedTreasuryReceiver) ||
      input.receiver.toLowerCase() !== input.verifiedTreasuryReceiver.toLowerCase())
    throw new Error("NOWWW treasury receiver or payment amount is not authorised.");
  const observed = Date.parse(q.observedAt), expires = Date.parse(q.expiresAt);
  if (!q.feedVerified || !q.source?.trim() ||
      !Number.isFinite(observed) || !Number.isFinite(expires) ||
      observed > now.getTime() || now.getTime() >= expires ||
      expires - observed > 60_000 ||
      !positive.test(q.atomicNumerator) || !positive.test(q.zarCentDenominator))
    throw new Error("A current independently verified ZAR/USDC quotation is required.");
  const numerator = BigInt(q.atomicNumerator), denominator = BigInt(q.zarCentDenominator);
  // Round up: never silently undercharge the frozen ZAR obligation.
  const atomic = (BigInt(input.amountCents) * numerator + denominator - 1n) / denominator;
  if (atomic <= 0n || atomic > (2n ** 256n - 1n))
    throw new Error("Quoted USDC amount is outside contract bounds.");
  return {
    network: X402_MAINNET_NETWORK, asset: X402_MAINNET_USDC,
    payTo: input.verifiedTreasuryReceiver, amountAtomic: atomic.toString(),
    amountCents: input.amountCents, quote: q,
  };
}

/** Treasury receipt creates a liability to merchants and drivers; no payout is implied. */
export function nowwwTreasuryObligation(input: {
  receivedAtomic: bigint;
  settled: boolean;
  merchantDueCents: number;
  driverDueCents: number;
  platformDueCents: number;
  orderTotalCents: number;
}) {
  if (!input.settled || input.receivedAtomic <= 0n ||
      ![input.merchantDueCents, input.driverDueCents, input.platformDueCents, input.orderTotalCents]
        .every(x => Number.isSafeInteger(x) && x >= 0) ||
      input.merchantDueCents + input.driverDueCents + input.platformDueCents !== input.orderTotalCents)
    throw new Error("Merchant and driver liabilities require a reconciled full payment.");
  return {
    merchantLiabilityCents: input.merchantDueCents,
    driverLiabilityCents: input.driverDueCents,
    platformRevenueCents: input.platformDueCents,
    payoutsAuthorized: false as const,
  };
}
