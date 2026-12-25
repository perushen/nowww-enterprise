import assert from "node:assert/strict";
import test from "node:test";
import {reviewedCheckoutAmount,matchesPrivateCheckout,matchesPrivatePaymentResult} from "../lib/checkout-receipt";
const base={currency:"zar",totalCents:10000,creditAppliedCents:1000,total:100};
test("reviewed amount is exact authoritative cents less valid credit; never rounded fallback",()=>{
 assert.equal(reviewedCheckoutAmount(base),9000);
 for(const invalid of [{totalCents:null},{creditAppliedCents:undefined},{creditAppliedCents:-1},{creditAppliedCents:10000},{creditAppliedCents:1.1},{totalCents:100.1},{totalCents:"10000"},{currency:"USD"},{totalCents:0}])assert.equal(reviewedCheckoutAmount({...base,...invalid}),null);
});
test("Stripe review and result bind exact session and tested/live flag",()=>{
 const receipt={scope:"self",ownerId:"owner",authSubject:"sub",bookingId:"b",amountCents:9000,currency:"ZAR",mode:"stripe",provider:"stripe",testMode:false,sessionId:"cs_live_synthetic",url:"https://checkout.stripe.com/c/pay/synthetic"};
 assert.equal(matchesPrivateCheckout(receipt,"b","sub",9000),true);
 if(!matchesPrivateCheckout(receipt,"b","sub",9000))throw Error("invalid fixture");
 const result={ok:true,scope:"self",ownerId:"owner",authSubject:"sub",bookingId:"b",provider:"stripe",sessionId:"cs_live_synthetic",amountCents:9000,currency:"ZAR",testMode:false,paymentStatus:"unpaid",bookingStatus:"PENDING"};
 assert.equal(matchesPrivatePaymentResult(result,receipt,"sub"),true);
 for(const invalid of [{sessionId:"cs_other"},{testMode:true},{reference:"other"},{paymentStatus:["paid"]},{bookingStatus:["PENDING"]}])assert.equal(matchesPrivatePaymentResult({...result,...invalid},receipt,"sub"),false);
});
