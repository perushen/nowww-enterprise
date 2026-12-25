import { currentRewardSpendMatches } from "@/lib/payment-provenance-server";
import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";
import { classifyStoredPayment } from "@/lib/payment-provenance";
import {paymentRefundProvenanceSelect,refundProvenance} from "@/lib/payment-refund-provenance";
import type { PaymentReviewState } from "@/lib/customer-order-status";
import { prisma } from "@/lib/prisma";
import { SNAPSHOT_REVIEW_TYPE,SNAPSHOT_REFUND_REVIEW_TYPE } from "@/lib/commerce-payment-snapshot";

export class CustomerPaymentReviewUnavailable extends Error{
 constructor(){super("Could not verify the payment review status. Refresh your orders.");}
}
/** One bounded owner-scoped query. Never send receipt IDs, amounts, raw event
 * status/detail or provider references to the customer, even after an operator
 * acknowledges a held event. A refund observation is review, not refund proof. */
export async function customerPaymentReviews(ownerId:string,bookingIds:string[],observed?:Array<{id:string;paymentStatus:string}>){
 if(!ownerId||bookingIds.some(id=>typeof id!=="string"||!id)||new Set(bookingIds).size!==bookingIds.length||bookingIds.length>100)throw new CustomerPaymentReviewUnavailable();
 const result=new Map<string,PaymentReviewState>(bookingIds.map(id=>[id,"CLEAR"]));
 if(!bookingIds.length)return result;
 // Distinct type and booking means no fetch of historical repeat receipts.
 const rows=await prisma.paymentEvent.findMany({where:{bookingId:{in:bookingIds},booking:{is:{userId:ownerId}},type:{in:[SNAPSHOT_REVIEW_TYPE,SNAPSHOT_REFUND_REVIEW_TYPE]}},
  select:{bookingId:true,type:true},distinct:["bookingId","type"]}).catch(()=>{throw new CustomerPaymentReviewUnavailable()});
 if(!Array.isArray(rows))throw new CustomerPaymentReviewUnavailable();
 for(const row of rows){
  if(!row||!row.bookingId||!result.has(row.bookingId)||![SNAPSHOT_REVIEW_TYPE,SNAPSHOT_REFUND_REVIEW_TYPE].includes(row.type))throw new CustomerPaymentReviewUnavailable();
  if(row.type===SNAPSHOT_REFUND_REVIEW_TYPE)result.set(row.bookingId,"REFUND_REVIEW");
  else if(result.get(row.bookingId)!=="REFUND_REVIEW")result.set(row.bookingId,"HELD");
 }
 // A legacy optimistic PAID state is not a verified customer receipt. Re-read
 // only those exact owner-scoped rows; a missing or foreign row is unavailable.
 // Local rehearsal does not require a live provider.
 const paidIds=(observed??[]).filter(b=>["PAID","REFUNDED"].includes(b.paymentStatus)).map(b=>b.id);
 if(paidIds.length&&!isLocalDemoAllowed()){
   if(paidIds.some(id=>!result.has(id))||new Set(paidIds).size!==paidIds.length)throw new CustomerPaymentReviewUnavailable();
   const proven=await prisma.booking.findMany({where:{id:{in:paidIds},userId:ownerId},select:{...paymentRefundProvenanceSelect,userId:true},take:paidIds.length})
     .catch(()=>{throw new CustomerPaymentReviewUnavailable()});
   if(!Array.isArray(proven)||proven.length!==paidIds.length||new Set(proven.map(row=>row.id)).size!==paidIds.length||
     proven.some(row=>row.userId!==ownerId||!paidIds.includes(row.id)||observed?.find(b=>b.id===row.id)?.paymentStatus!==row.paymentStatus))
       throw new CustomerPaymentReviewUnavailable();
   for(const row of proven){
     if(result.get(row.id)!=="CLEAR")continue;
     const refund=refundProvenance(row);
     if(refund==="REVIEW_REQUIRED"||row.paymentStatus==="REFUNDED"&&refund!=="VERIFIED_FULL_LIVE")result.set(row.id,"REFUND_REVIEW");
     else if(classifyStoredPayment(row).kind!=="LIVE_VERIFIED"||!await currentRewardSpendMatches(row))result.set(row.id,row.paymentStatus==="REFUNDED"?"REFUND_REVIEW":"HELD");
   }
 }
 return result;
}
