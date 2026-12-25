/** Deterministic booking keys are not authority by themselves. Match the
 * original immutable quote fields, not mutable payment/driver progress.
 * JSONB may return object keys in a different order from the signed payload. */
function object(value:unknown):value is Record<string,unknown>{
 return !!value&&typeof value==="object"&&!Array.isArray(value);
}
export function sameReviewedJson(a:unknown,b:unknown):boolean{
 if(a===b)return true;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>sameReviewedJson(v,b[i]));
 if(!object(a)||!object(b))return false;
 const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameReviewedJson(a[k],b[k]));
}
type Binding={id:string;userId:string;type:string;totalCents:number;vendorId:string|null;fulfillment:string;pickup:unknown;dropoff:unknown;log:Record<string,unknown>;legacyTransportQuoteId?:string};
export function requireReviewedBooking<T>(row:T,binding:Binding):T{
 if(!object(row)||row.userId!==binding.userId)throw new Error("Order unavailable");
 const log=row.aiAgentLog;
 if(row.id!==binding.id||row.type!==binding.type||row.totalCents!==binding.totalCents||
    row.total!==binding.totalCents/100||row.currency!=="zar"||row.vendorId!==binding.vendorId||row.fulfillment!==binding.fulfillment||
    !sameReviewedJson(row.pickup,binding.pickup)||!sameReviewedJson(row.dropoff??null,binding.dropoff??null)||
    !object(log)||!Object.entries(binding.log).every(([key,value])=>sameReviewedJson(log[key],value))||
    (binding.legacyTransportQuoteId!==undefined&&log.quoteId!==undefined&&log.quoteId!==binding.legacyTransportQuoteId)||
    !["PENDING","ASSIGNED","IN_PROGRESS","ARRIVED"].includes(String(row.status))||
    !["UNPAID","PENDING","FAILED","PAID","TEST_PAID","TEST_REFUNDED"].includes(String(row.paymentStatus)))
   throw new Error("Could not verify the original request. Check Orders.");
 return row;
}
export function uniqueConfirmationConflict(error:unknown){
 return !!error&&typeof error==="object"&&"code" in error&&error.code==="P2002";
}
