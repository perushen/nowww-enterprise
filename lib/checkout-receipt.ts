import {isDirectOrderJson} from "./customer-order-status";
import {safeCheckoutUrl} from "./checkout-url";

function object(x:unknown):x is Record<string,unknown>{return !!x&&typeof x==="object"&&!Array.isArray(x)}
function string(x:unknown):x is string{return typeof x==="string"&&x.trim().length>0}
export function validCheckoutCents(x:unknown):x is number{return typeof x==="number"&&Number.isSafeInteger(x)&&x>0}
/** No rounded float, missing credit, unknown currency or zero charge can authorize review. */
export function reviewedCheckoutAmount(order:unknown):number|null{
 if(!object(order)||typeof order.currency!=="string"||order.currency.toUpperCase()!=="ZAR"||
  !validCheckoutCents(order.totalCents)||typeof order.creditAppliedCents!=="number"||
  !Number.isSafeInteger(order.creditAppliedCents)||order.creditAppliedCents<0||order.creditAppliedCents>=order.totalCents)return null;
 return order.totalCents-order.creditAppliedCents;
}
export type CheckoutReview={ownerId:string;amountCents:number};
export type PrivateCheckoutReceipt={
 scope:"self";ownerId:string;authSubject:string;bookingId:string;amountCents:number;currency:"ZAR";
 provider:"paystack"|"stripe";mode:"paystack"|"stripe";testMode:boolean;url:string;reference?:string;sessionId?:string;
};
const key=(v:unknown)=>typeof v==="string"&&/^[a-zA-Z0-9_.=-]{1,150}$/.test(v);
export function matchesPrivateCheckout(data:unknown, bookingId:string, subject:string|null, amountCents:number):data is PrivateCheckoutReceipt{
 if(!object(data)||data.scope!=="self"||!subject||data.authSubject!==subject||!string(data.ownerId)||
  data.bookingId!==bookingId||!validCheckoutCents(amountCents)||data.amountCents!==amountCents||data.currency!=="ZAR"||
  typeof data.testMode!=="boolean"||data.provider!==data.mode)return false;
 if(data.mode==="paystack"){if(!key(data.reference)||data.sessionId!==undefined)return false}
 else if(data.mode==="stripe"){if(!key(data.sessionId)||!String(data.sessionId).startsWith("cs_")||data.reference!==undefined)return false}
 else return false;
 try{safeCheckoutUrl(data.url,data.provider);return true}catch{return false}
}
export function matchesPrivatePaymentResult(data:unknown,opened:PrivateCheckoutReceipt,subject:string|null){
 if(!object(data)||!matchesPrivateCheckout(opened,opened.bookingId,subject,opened.amountCents))return false;
 return data.ok===true&&data.scope==="self"&&data.ownerId===opened.ownerId&&data.authSubject===subject&&
  data.bookingId===opened.bookingId&&data.provider===opened.provider&&data.amountCents===opened.amountCents&&data.currency==="ZAR"&&
  data.testMode===opened.testMode&&data.reference===opened.reference&&data.sessionId===opened.sessionId&&
  typeof data.bookingStatus==="string"&&["PENDING","ASSIGNED","IN_PROGRESS","ARRIVED","COMPLETED","CANCELLED"].includes(data.bookingStatus)&&
  (typeof data.paymentStatus==="string"&&["paid","pending","failed"].includes(data.paymentStatus)||(opened.provider==="stripe"&&data.paymentStatus==="unpaid"));
}
export function privateCheckoutHttp(response:Pick<Response,"status"|"redirected"|"url"|"headers">,url:string){
 return isDirectOrderJson(response,url);
}
