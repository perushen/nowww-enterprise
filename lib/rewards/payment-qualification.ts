import { currentRewardSettlementMatches,type SettlementProofDb } from "@/lib/rewards/settlement-proof";
import { classifyStoredPayment } from "@/lib/payment-provenance";
import { paymentRefundProvenanceSelect, refundProvenance,type StoredRefundPayment } from "@/lib/payment-refund-provenance";
export { VERIFIED_FULL_LIVE_REFUND } from "@/lib/payment-refund-provenance";
export const rewardPaymentSelect=paymentRefundProvenanceSelect;
/** Rewards require actual completed, live, unrefunded payment evidence. */
export function rewardPaymentVerdict(row:StoredRefundPayment|null|undefined):"QUALIFYING"|"SANDBOX"|"REFUNDED_VERIFIED"|"REVIEW" {
  const charge=classifyStoredPayment(row);
  if(charge.kind==="SANDBOX")return "SANDBOX";
  if(!row||charge.kind!=="LIVE_VERIFIED")return "REVIEW";
  const refund=refundProvenance(row);
  if(refund==="VERIFIED_FULL_LIVE")return "REFUNDED_VERIFIED";
  return row.paymentStatus==="PAID"&&row.status==="COMPLETED"&&refund==="NOT_RECORDED"?"QUALIFYING":"REVIEW";
}

/** Authoritative award/return eligibility checks current posted debit, audit,
 * and settlement entries inside the same transaction as the award. */
export async function verifiedRewardPaymentVerdict(db:SettlementProofDb,row:StoredRefundPayment|null|undefined){
 const verdict=rewardPaymentVerdict(row);
 if(row&&(verdict==="QUALIFYING"||verdict==="REFUNDED_VERIFIED")&&!await currentRewardSettlementMatches(db,row))return "REVIEW" as const;
 return verdict;
}
