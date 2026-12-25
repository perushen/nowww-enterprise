/** Charge/refund evidence cannot be resolved by a text-only operator note. */
export function paymentEvidenceRequiresReconciliation(type:string):boolean {
  return ["settlement.snapshot_review","settlement.snapshot_refund_review","checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.confirmed_by_client","charge.success","charge.test_success"].includes(type)||
    type.startsWith("refund.")||type==="charge.refunded";
}
