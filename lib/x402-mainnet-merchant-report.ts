/**
 * NOWWW treasury obligations for real USDC receipts. All amounts shown to
 * merchants and drivers are ZAR cents under their contract, regardless of the
 * USDC asset delivered to the treasury.
 *
 * This report never authorizes a ZAR payout, token conversion or refund.
 */
export type TreasuryReconciliationInput = {
  bookingId: string;
  status: string;
  paymentStatus: string;
  provider: string | null;
  totalCents: number;
  creditCents: number;
  merchantId: string | null;
  intent: {
    status: string; amountCents: number; amountAtomic: string;
    receiver: string; transaction: string | null;
    receiptVerified: boolean;
  };
  ledger: Array<{ account: string; amountCents: number; currency: string; reference: string }>;
  providerEvents: Array<{ providerEventId: string; amountCents: number | null; bookingId: string | null }>;
};
export type TreasuryReconciliation = {
  bookingId: string;
  reconciled: boolean;
  discrepancies: string[];
  customerChargeCents: number;
  platformCreditCents: number;
  merchantLiabilityCents: number;
  driverLiabilityCents: number;
  transportHeldCents: number;
  ledgerNetCents: number;
  awaitingCompletion: boolean;
  payoutReleaseAuthorized: false;
};
const sum = (rows: {amountCents:number}[]) => rows.reduce((t, r) => t + r.amountCents, 0);
export function reconcileNowwwTreasuryLedger(x: TreasuryReconciliationInput): TreasuryReconciliation {
  const problems: string[] = [];
  if (x.provider !== "x402-mainnet" || x.intent.status !== "PAID" ||
      x.paymentStatus !== "PAID" || !x.intent.receiptVerified ||
      !x.intent.transaction || !/^0x[0-9a-fA-F]{64}$/.test(x.intent.transaction))
    problems.push("Original Base USDC receipt and paid booking are not both verified.");
  const invalid = !Number.isSafeInteger(x.totalCents) || x.totalCents <= 0 ||
    !Number.isSafeInteger(x.creditCents) || x.creditCents < 0 ||
    x.ledger.some(e => !Number.isSafeInteger(e.amountCents) || e.currency.toLowerCase() !== "zar");
  if (invalid) problems.push("Ledger includes invalid monetary amounts or currencies.");
  const customer = sum(x.ledger.filter(e => e.account === "CUSTOMER" && e.reference.endsWith(":charge")));
  const credits = sum(x.ledger.filter(e => e.account === "PLATFORM" && e.reference.endsWith(":reward-credit")));
  const merchants = -sum(x.ledger.filter(e => e.account === "MERCHANT"));
  const drivers = -sum(x.ledger.filter(e => e.account === "DRIVER"));
  const heldRaw = -sum(x.ledger.filter(e => e.account === "PLATFORM" &&
    (e.reference.endsWith(":transport-hold") || e.reference.endsWith(":transport-release"))));
  const held = heldRaw === 0 ? 0 : heldRaw;
  const net = sum(x.ledger);
  if (x.ledger.length === 0 || net !== 0) problems.push("Booking ledger does not balance.");
  if (customer !== x.intent.amountCents) problems.push("Customer charge does not match the verified USDC intent.");
  if (credits !== x.creditCents) problems.push("Platform-funded reward credit is missing.");
  if (customer + credits !== x.totalCents) problems.push("Collected plus funded amount does not equal order total.");
  if (x.intent.amountCents + x.creditCents !== x.totalCents) problems.push("Frozen payment differs from order snapshot.");
  if (merchants < 0 || drivers < 0 || held < 0 ||
      merchants + drivers + held > x.totalCents) problems.push("Recipient liabilities exceed order value.");
  if (!x.merchantId && merchants !== 0) problems.push("Unassigned merchant liability.");
  const matchedEvents = x.providerEvents.filter(e =>
    e.providerEventId === "x402-mainnet:settled:" + x.intent.transaction?.toLowerCase() &&
    e.bookingId === x.bookingId && e.amountCents === x.intent.amountCents);
  if (matchedEvents.length !== 1) problems.push("Single matching durable payment event is missing.");
  return {
    bookingId: x.bookingId, reconciled: problems.length === 0,
    discrepancies: problems,
    customerChargeCents: customer, platformCreditCents: credits,
    merchantLiabilityCents: merchants, driverLiabilityCents: drivers,
    transportHeldCents: held, ledgerNetCents: net,
    awaitingCompletion: !["COMPLETED","CANCELLED"].includes(x.status),
    // Conversion liquidity and legal payout instructions have a separate gate.
    payoutReleaseAuthorized: false,
  };
}
