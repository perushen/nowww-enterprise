import {isDirectOrderJson,matchesCustomerBooking,canReviewCustomerPayment,paymentReviewHeld,REVIEW_PAYMENT_MESSAGE} from "./customer-order-status";
import {matchesPrivateCheckout,reviewedCheckoutAmount,validCheckoutCents,type PrivateCheckoutReceipt} from "./checkout-receipt";
type Fetcher=(path:string,init:RequestInit)=>Promise<Response>;
type Input={origin:string;owner:string;bookingId:string;expectedAmountCents:number;provider?:"auto"|"paystack"|"stripe";isCurrent:()=>boolean;fetcher:Fetcher;signal?:AbortSignal};
const unverified=()=>new Error("Could not verify checkout. Refresh your order before trying again.");
function obj(x:unknown):x is Record<string,unknown>{return !!x&&typeof x==="object"&&!Array.isArray(x)}
export async function reviewWebCheckout(input:Input):Promise<PrivateCheckoutReceipt>{
 const {origin,owner,bookingId,expectedAmountCents,isCurrent,fetcher,signal}=input;
 const current=()=>{if(!owner||!bookingId||!isCurrent()||signal?.aborted)throw unverified()};
 if(!validCheckoutCents(expectedAmountCents))throw new Error("Refresh and review the exact amount before paying.");
 current();
 const detailPath=`/api/bookings/${encodeURIComponent(bookingId)}?scope=self`;
 const res=await fetcher(detailPath,{cache:"no-store",redirect:"error",signal});
 const detail:unknown=await res.json();current();
 if(!isDirectOrderJson(res,new URL(detailPath,origin).href)||!matchesCustomerBooking(detail,bookingId,owner)
    ||!obj(detail)||!obj(detail.booking)||typeof detail.authSubject!=="string"||!detail.authSubject)throw unverified();
 const row=detail.booking;
 if(paymentReviewHeld(row))throw new Error(REVIEW_PAYMENT_MESSAGE);
 if(!canReviewCustomerPayment(row)||reviewedCheckoutAmount(row)!==expectedAmountCents)throw new Error("Your order or amount changed. Refresh and review before paying.");
 const path="/api/checkout?scope=self";
 current();
 const response=await fetcher(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({bookingId,provider:input.provider??"auto",expectedAmountCents}),cache:"no-store",redirect:"error",signal});
 const data:unknown=await response.json();current();
 if(!response.ok&&obj(data)&&typeof data.error==="string")throw new Error(data.error);
 if(!isDirectOrderJson(response,new URL(path,origin).href)||!matchesPrivateCheckout(data,bookingId,detail.authSubject,expectedAmountCents)||data.ownerId!==owner)throw unverified();
 return data;
}
export function sameReviewedCheckout(a:PrivateCheckoutReceipt,b:PrivateCheckoutReceipt){
 return a.scope==="self"&&b.scope==="self"&&a.ownerId===b.ownerId&&a.authSubject===b.authSubject&&a.bookingId===b.bookingId&&
   a.amountCents===b.amountCents&&a.currency===b.currency&&a.provider===b.provider&&a.mode===b.mode&&a.testMode===b.testMode&&
   a.reference===b.reference&&a.sessionId===b.sessionId&&a.url===b.url;
}
export function confirmedBookingId(response:Pick<Response,"status"|"redirected"|"url"|"headers">,data:unknown,url:string,expected:string){
 if(!expected||!isDirectOrderJson(response,url)||!obj(data)||data.bookingId!==expected||
    typeof data.paymentStatus!=="string"||!["UNPAID","PENDING","FAILED","PAID"].includes(data.paymentStatus))throw new Error("Could not verify the original order. Check Orders before trying again.");
 return expected;
}
