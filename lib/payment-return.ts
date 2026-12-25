/** Scoped payment callback verification. A provider receipt is not a licence
 * to display a different order's state or imply financial settlement. */
import {isDirectOrderJson,matchesCustomerBooking,paymentReviewHeld,paymentReviewClear,isTestPaymentStatus} from "./customer-order-status";
import {reviewedCheckoutAmount,validCheckoutCents} from "./checkout-receipt";
export type PaymentReturn =
  | { status: "checking" }
  | { status: "paid" | "pending" | "failed"; id?: string; testMode: boolean }
  | { status: "cancelled"; id?: string; testMode: boolean; paymentObserved: boolean }
  | { status: "review"; id:string }
  | { status: "test_refunded"; id:string;testMode:true }
  | { status: "unverified" }
  | { status: "offline" };

export type ReturnParams={reference:string|null;sessionId:string|null;bookingId:string|null;provider:"paystack"|"stripe"|"demo"|null;valid:boolean};
export function returnParams(query:URLSearchParams):ReturnParams{
 const provider=query.get("provider"),reference=query.get("reference"),trxref=query.get("trxref"),sessionId=query.get("session_id"),bookingId=query.get("booking_id");
 const unique=["provider","reference","trxref","session_id","booking_id","demo"].every(key=>query.getAll(key).length<=1);
 const id=!!bookingId&&/^[a-zA-Z0-9_-]{1,160}$/.test(bookingId);
 const ref=reference||trxref;
 const kind=provider==="paystack"||provider==="stripe"||provider==="demo"?provider:null;
 const valid=unique&&id&&(kind==="paystack"?!!ref&&/^[a-zA-Z0-9.=-]{1,100}$/.test(ref)&&(!reference||!trxref||reference===trxref)&&!sessionId&&!query.has("demo"):
  kind==="stripe"?!!sessionId&&/^cs_[a-zA-Z0-9_]{1,150}$/.test(sessionId)&&!ref&&!query.has("demo"):
  kind==="demo"?query.get("demo")==="1"&&!ref&&!sessionId:false);
 return {reference:kind==="paystack"?ref:null,sessionId:kind==="stripe"?sessionId:null,bookingId,provider:kind,valid};
}
export function paymentCheckUrl(params:ReturnParams):string|null{
 if(!params.valid||!params.bookingId)return null;
 const id=encodeURIComponent(params.bookingId);
 if(params.provider==="paystack")return `/api/checkout/paystack/confirm?reference=${encodeURIComponent(params.reference!)}&bookingId=${id}&scope=self`;
 if(params.provider==="stripe")return `/api/checkout/confirm?session_id=${encodeURIComponent(params.sessionId!)}&bookingId=${id}&scope=self`;
 return `/api/bookings/${id}?scope=self`;
}
type Fetcher=(url:string)=>Promise<Response>;
type Context={owner:string;origin:string;isCurrent?:()=>boolean};
function obj(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==="object"&&!Array.isArray(v)}
const unknown:PaymentReturn={status:"unverified"};
const offline:PaymentReturn={status:"offline"};
const states=["PENDING","ASSIGNED","IN_PROGRESS","ARRIVED","COMPLETED","CANCELLED"];
function validProviderReceipt(data:unknown,p:ReturnParams,owner:string):data is Record<string,unknown>{
 return obj(data)&&data.ok===true&&data.scope==="self"&&data.ownerId===owner&&typeof data.authSubject==="string"&&!!data.authSubject&&
  data.bookingId===p.bookingId&&data.provider===p.provider&&data.currency==="ZAR"&&validCheckoutCents(data.amountCents)&&typeof data.testMode==="boolean"&&
  (p.provider==="paystack"?data.reference===p.reference&&data.sessionId===undefined:data.sessionId===p.sessionId&&data.reference===undefined)&&
  typeof data.bookingStatus==="string"&&states.includes(data.bookingStatus)&&
  typeof data.paymentStatus==="string"&&(["paid","pending","failed"].includes(data.paymentStatus)||(p.provider==="stripe"&&data.paymentStatus==="unpaid"));
}
export async function checkPayment(params:ReturnParams,fetcher:Fetcher,context:Context):Promise<PaymentReturn>{
 const path=paymentCheckUrl(params);
 const current=()=>!!context.owner&&(context.isCurrent?.()??true);
 if(!path||!params.bookingId||!current())return unknown;
 async function read(url:string):Promise<{data:unknown}|{failure:PaymentReturn}>{
  let res:Response;
  try{res=await fetcher(url)}catch(err){if(err instanceof DOMException&&err.name==="AbortError")throw err;return {failure:offline}}
  if(!current()||!isDirectOrderJson(res,new URL(url,context.origin).href))return {failure:unknown};
  try{const data=await res.json();return current()?{data}:{failure:unknown}}
  catch(err){if(err instanceof DOMException&&err.name==="AbortError")throw err;return {failure:err instanceof SyntaxError?unknown:offline}}
 }
 const id=params.bookingId;
 const detailPath=`/api/bookings/${encodeURIComponent(id)}?scope=self`;
 const review=(data:unknown)=>matchesCustomerBooking(data,id,context.owner)&&obj(data)&&obj(data.booking)&&paymentReviewHeld(data.booking);
 if(params.provider!=="demo"){
  // Read the private hold before contacting the payment provider, then re-read
  // after its verdict so a hold arriving mid-verification cannot be lost.
  const initial=await read(detailPath);
  if("failure" in initial)return initial.failure;
  if(review(initial.data))return {status:"review",id};
  if(!matchesCustomerBooking(initial.data,id,context.owner)||!obj(initial.data)||!obj(initial.data.booking)||!(paymentReviewClear(initial.data.booking)||(initial.data.booking.paymentReview==="CLEAR"&&isTestPaymentStatus(initial.data.booking.paymentStatus))))return unknown;
 }
 const first=await read(path);
 if("failure" in first){
  if(params.provider!=="demo"&&first.failure.status==="unverified"&&current()){
    const own=await read(detailPath);if(!("failure" in own)&&review(own.data)&&current())return {status:"review",id};
  }
  return first.failure;
 }
 if(params.provider==="demo"){
  const data=first.data;
  if(!matchesCustomerBooking(data,id,context.owner)||!obj(data)||!obj(data.booking))return unknown;
  if(review(data))return {status:"review",id};
  const row=data.booking;if(!paymentReviewClear(row))return unknown;const log=obj(row.aiAgentLog)?row.aiAgentLog:null;
  if(row.paymentProvider!=="demo"||!obj(log?.payment)||log.payment.mode!=="demo")return unknown;
  if(row.status==="CANCELLED")return {status:"cancelled",id,testMode:true,paymentObserved:row.paymentStatus==="PAID"||row.paymentStatus==="REFUNDED"};
  if(row.paymentStatus==="PAID")return {status:"paid",id,testMode:true};
  if(row.paymentStatus==="FAILED")return {status:"failed",id,testMode:true};
  if(["UNPAID","PENDING"].includes(String(row.paymentStatus)))return {status:"pending",id,testMode:true};
  return unknown;
 }
 const receipt=first.data;
 if(!validProviderReceipt(receipt,params,context.owner))return unknown;
 const detail=await read(detailPath);
 if("failure" in detail)return detail.failure;
 const data=detail.data;
 if(!matchesCustomerBooking(data,id,context.owner)||!obj(data)||data.authSubject!==receipt.authSubject||!obj(data.booking))return unknown;
 if(review(data))return {status:"review",id};
 const row=data.booking;if(!(paymentReviewClear(row)||(row.paymentReview==="CLEAR"&&isTestPaymentStatus(row.paymentStatus))))return unknown;
 if(row.paymentProvider!==params.provider)return unknown;
 const paymentObserved=receipt.paymentStatus==="paid";
 const recordedPaid=receipt.testMode===true?isTestPaymentStatus(row.paymentStatus):row.paymentStatus==="PAID"||row.paymentStatus==="REFUNDED";
 if(isTestPaymentStatus(row.paymentStatus)&&receipt.testMode!==true)return unknown;
 if(row.paymentStatus==="TEST_REFUNDED"&&receipt.testMode===true&&paymentObserved&&row.status===receipt.bookingStatus&&reviewedCheckoutAmount(row)===receipt.amountCents)return {status:"test_refunded",id,testMode:true};
 if(row.status==="CANCELLED"||receipt.bookingStatus==="CANCELLED"){
  if(row.status!=="CANCELLED"||paymentObserved!==recordedPaid)return unknown;
  return {status:"cancelled",id,testMode:receipt.testMode===true,paymentObserved};
 }
 if(row.status!==receipt.bookingStatus||reviewedCheckoutAmount(row)!==receipt.amountCents||paymentObserved!==recordedPaid||row.paymentStatus==="REFUNDED")return unknown;
 if(paymentObserved)return {status:"paid",id,testMode:receipt.testMode===true};
 if(!["UNPAID","PENDING","FAILED"].includes(String(row.paymentStatus)))return unknown;
 return {status:receipt.paymentStatus==="failed"?"failed":"pending",id,testMode:receipt.testMode===true};
}
