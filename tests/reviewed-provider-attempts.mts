import {syntheticReservedRewardRows} from "./support/synthetic-reward-reservation";
import assert from "node:assert/strict";
import test from "node:test";
import { installSyntheticPaymentProvider, setSyntheticPaymentMode } from "./support/synthetic-payment-provider";
Object.assign(process.env,{NODE_ENV:"test"});
// Dynamic Prisma/provider fault fixtures intentionally contain malformed fields.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R=Record<string,any>;
let booking:R,attempt:R|null,transaction:R,session:R;let calls:string[],beforeClaim:R|null,providerBody:R|null;let reservationEvidence=true,dropEvidenceDuringProvider=false;
function reset(){reservationEvidence=true;dropEvidenceDuringProvider=false;setSyntheticPaymentMode("test");booking={id:"b",userId:"owner",type:"GROCERY",status:"PENDING",paymentStatus:"UNPAID",vendorId:"v",vendor:{id:"v",proposalOnly:false,approvalStatus:"APPROVED"},currency:"zar",total:100,totalCents:10000,creditAppliedCents:1000,paymentProvider:null,stripeSessionId:null,user:{email:"synthetic@example.invalid"}};attempt=null;transaction={reference:"",domain:"test",amount:9000,currency:"ZAR",status:"pending"};session={id:"cs_test_fixture",url:"https://checkout.stripe.com/c/pay/fixture",metadata:{bookingId:"b",userId:"owner"},amount_total:9000,currency:"zar",status:"open",payment_status:"unpaid",livemode:false};calls=[];beforeClaim=null;providerBody=null}
reset();
const matches=(row:R,where:R):boolean=>Object.entries(where).every(([k,v])=>k==="OR"?v.some((x:R)=>matches(row,x)):v&&typeof v==="object"&&"in" in v?v.in.includes(row[k]):v&&typeof v==="object"&&"notIn" in v?!v.notIn.includes(row[k]):row[k]===v);
const db={rewardEntry:{findMany:async({where}:R)=>reservationEvidence?syntheticReservedRewardRows(where,"owner",booking.id,1000):[]},booking:{findUnique:async()=>structuredClone(booking),updateMany:async({where,data}:R)=>{if(beforeClaim){Object.assign(booking,beforeClaim);beforeClaim=null}if(!matches(booking,where))return {count:0};Object.assign(booking,data);return {count:1}}},
 paystackAttempt:{findUnique:async({where,include}:R)=>attempt&&matches(attempt,where)?{...structuredClone(attempt),...(include?.booking?{booking:structuredClone(booking)}:{})}:null,create:async({data}:R)=>{attempt={id:"a",createdAt:new Date(),checkoutUrl:null,...data};transaction.reference=attempt!.reference;return structuredClone(attempt)},update:async({data}:R)=>{Object.assign(attempt!,data);return structuredClone(attempt)}},bookingEvent:{create:async()=>({})},paymentEvent:{findFirst:async()=>null},$transaction:async(fn:(tx:R)=>Promise<unknown>)=>fn(db)};
Object.assign(globalThis,{prisma:db});
installSyntheticPaymentProvider({
 create:async(body:R)=>{calls.push("stripe-create");providerBody=body;if(dropEvidenceDuringProvider)reservationEvidence=false;return session},retrieve:async()=>{calls.push("stripe-retrieve");return session},expire:async()=>{calls.push("stripe-expire");},
 verify:async()=>{calls.push("paystack-verify");return transaction},initialize:async(_path:string,body:R)=>{calls.push("paystack-initialize");providerBody=body;if(dropEvidenceDuringProvider)reservationEvidence=false;return {reference:body.reference,authorization_url:"https://checkout.paystack.com/fixture"}}
});
const {createStripeCheckout}=await import("../lib/payments");const {createPaystackCheckout,confirmPaystackPayment}=await import("../lib/paystack-payments");
const expected={ownerId:"owner",amountCents:9000};
test("real helpers refuse mismatched reviewed owner or amount before any provider call",async()=>{
 for(const create of [createStripeCheckout,createPaystackCheckout])for(const review of [{ownerId:"other",amountCents:9000},{ownerId:"owner",amountCents:8999}]){reset();await assert.rejects(create("b",review));assert.equal(calls.length,0)}
});
test("real helpers conditional claim includes owner and exact stored cents",async()=>{
 for(const create of [createStripeCheckout,createPaystackCheckout])for(const change of [{userId:"other"},{totalCents:9900},{creditAppliedCents:900}]){reset();beforeClaim=change;await assert.rejects(create("b",expected),/Order changed/);assert.equal(calls.length,0)}
});
test("real Paystack retry and pending result refuse a foreign provider amount/reference/domain",async()=>{
 reset();const r=await createPaystackCheckout("b",expected);assert.equal(r.testMode,true);
 const receipt={bookingId:"b",ownerId:"owner",amountCents:9000,mode:"test"};
 assert.equal((await confirmPaystackPayment(r.reference,receipt)).paymentStatus,"pending");
 for(const patch of [{amount:1},{reference:"foreign"},{domain:"live"},{currency:"USD"}]){
  const saved=transaction;transaction={...transaction,...patch};await assert.rejects(confirmPaystackPayment(r.reference,receipt));await assert.rejects(createPaystackCheckout("b",expected));transaction=saved;
 }
 transaction.status="unknown";await assert.rejects(confirmPaystackPayment(r.reference,receipt));assert.equal(calls.filter(x=>x==="paystack-initialize").length,1);assert.equal(booking.paymentStatus,"PENDING");
});
test("real Stripe review only saves a matching provider session",async()=>{
 reset();assert.equal((await createStripeCheckout("b",expected)).session.id,session.id);assert.equal(booking.stripeSessionId,session.id);
 reset();session.amount_total=1;await assert.rejects(createStripeCheckout("b",expected));assert.equal(booking.stripeSessionId,null);assert.deepEqual(calls,["stripe-create"]);
});

test("scoped Paystack and Stripe provider callback URLs carry the exact reviewed booking",async()=>{
 reset();await createPaystackCheckout("b",expected);const pay=new URL(providerBody!.callback_url);assert.equal(pay.searchParams.get("booking_id"),"b");assert.equal(pay.searchParams.get("provider"),"paystack");
 reset();await createStripeCheckout("b",expected);const stripe=new URL(providerBody!.success_url);assert.equal(stripe.searchParams.get("booking_id"),"b");assert.equal(stripe.searchParams.get("provider"),"stripe");
});

 test("unverified reserved credit refuses provider initialization and retry without changing quoted cents",async()=>{
  for(const create of [createStripeCheckout,createPaystackCheckout]){reset();reservationEvidence=false;await assert.rejects(create("b",expected),/reward credit needs verification/);assert.equal(calls.length,0);assert.equal(booking.creditAppliedCents,1000);}
 });
 test("reservation lost during provider initialization cannot expose a newly opened payment URL",async()=>{
  for(const create of [createStripeCheckout,createPaystackCheckout]){reset();dropEvidenceDuringProvider=true;await assert.rejects(create("b",expected),/reward credit needs verification/);assert.equal(calls.length,1);assert.equal(booking.creditAppliedCents,1000);}
 });
