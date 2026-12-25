/** Provider test-mode receipts are immutable evidence of a simulator, not money.
 * Keep distinct terminal booking states so existing PAID-only merchant, driver,
 * ledger, rewards and recovery predicates cannot see a new test settlement. */
export function isTestPaymentStatus(value:unknown):boolean {
  return value==="TEST_PAID"||value==="TEST_REFUNDED";
}
export const TEST_PAYMENT_MESSAGE="Test payment confirmed. No real money was charged, and no order will be prepared or dispatched.";
export const TEST_REFUND_MESSAGE="Test refund recorded. No real money was received or returned.";

/** Known historical simulator rows need operator reconciliation; do not send
 * them to financial APIs. Do not infer mode from the current provider key. */
export function knownTestPayment(row:{paymentStatus?:unknown;stripeSessionId?:unknown;aiAgentLog?:unknown}):boolean {
  if(isTestPaymentStatus(row.paymentStatus))return true;
  const log=row.aiAgentLog&&typeof row.aiAgentLog==="object"&&!Array.isArray(row.aiAgentLog)?row.aiAgentLog as Record<string,unknown>:null;
  const payment=log?.payment&&typeof log.payment==="object"&&!Array.isArray(log.payment)?log.payment as Record<string,unknown>:null;
  return (typeof row.stripeSessionId==="string"&&row.stripeSessionId.startsWith("cs_test_"))||
    payment?.receiptMode==="test"||
    ((log?.source==="noah-commerce"||log?.source==="transport")&&log.testMode===true);
}
