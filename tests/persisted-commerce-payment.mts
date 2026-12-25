import {syntheticReservedRewardRows} from "./support/synthetic-reward-reservation";
import assert from "node:assert/strict";
import test from "node:test";
import { installSyntheticPaymentProvider, setSyntheticPaymentMode } from "./support/synthetic-payment-provider";
Object.assign(process.env,{NODE_ENV:"test"});
// Dynamic Prisma/provider fault fixtures intentionally contain malformed fields.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R=Record<string,any>;
let booking:R,attempt:R|null,transaction:R,session:R;let recorded:R[]=[];let downstream:string[]=[];let writes=0;let auditReadFailure=false,auditWriteFailure=false;let refundFixture:R|null=null;let calls:string[],beforeClaim:R|null,providerBody:R|null;let lines:R[],damageAfterClaim=false,damageDuringProvider=false,readFailure=false;let providerMode:"test"|"live"|"unset"="test",switchModeDuringProvider=false;
function reset(){booking={id:"b",userId:"owner",type:"GROCERY",status:"PENDING",paymentStatus:"UNPAID",vendorId:"v",vendor:{id:"v",proposalOnly:false,approvalStatus:"APPROVED"},currency:"zar",total:100,totalCents:10000,creditAppliedCents:1000,paymentProvider:null,stripeSessionId:null,user:{email:"synthetic@example.invalid"}};attempt=null;transaction={reference:"",domain:"test",amount:9000,currency:"ZAR",status:"pending"};session={id:"cs_test_fixture",url:"https://checkout.stripe.com/c/pay/fixture",metadata:{bookingId:"b",userId:"owner"},amount_total:9000,currency:"zar",status:"open",payment_status:"unpaid",livemode:false};calls=[];beforeClaim=null;providerBody=null;lines=[];damageAfterClaim=false;damageDuringProvider=false;readFailure=false;providerMode="test";setSyntheticPaymentMode(providerMode);switchModeDuringProvider=false;recorded=[];writes=0;auditReadFailure=false;auditWriteFailure=false;refundFixture=null;downstream=[]}
reset();
const matches=(row:R,where:R):boolean=>Object.entries(where).every(([k,v])=>k==="OR"?v.some((x:R)=>matches(row,x)):k==="paymentEvents"? !recorded.some(r=>r.bookingId===row.id&&matches(r,v.none)):v&&typeof v==="object"&&"in" in v?v.in.includes(row[k]):v&&typeof v==="object"&&"notIn" in v?!v.notIn.includes(row[k]):v&&typeof v==="object"&&"equals" in v?JSON.stringify(row[k])===JSON.stringify(v.equals):row[k]===v);
const db={rewardEntry:{findMany:async({where}:R)=>syntheticReservedRewardRows(where,"owner",booking.id,1000)},booking:{findUnique:async()=>structuredClone(booking),findFirst:async({where}:R)=>matches(booking,where)?structuredClone(booking):null,updateMany:async({where,data}:R)=>{if(beforeClaim){Object.assign(booking,beforeClaim);beforeClaim=null}if(!matches(booking,where))return {count:0};writes++;Object.assign(booking,data);if(damageAfterClaim)lines=[];return {count:1}}},
 orderLine:{findMany:async()=>{if(readFailure)throw Error("private database host");return structuredClone(lines)}},paystackAttempt:{findUnique:async({where,include}:R)=>attempt&&matches(attempt,where)?{...structuredClone(attempt),...(include?.booking?{booking:structuredClone(booking)}:{})}:null,create:async({data}:R)=>{attempt={id:"a",createdAt:new Date(),checkoutUrl:null,...data};transaction.reference=attempt!.reference;return structuredClone(attempt)},update:async({data}:R)=>{Object.assign(attempt!,data);return structuredClone(attempt)}},bookingEvent:{create:async()=>({})},ledgerEntry:{createMany:async()=>{downstream.push("ledger");return {count:1}}},notification:{create:async()=>{downstream.push("notification");return {id:"notice"}}},rewardCreditReservation:{updateMany:async()=>{downstream.push("reward");return {count:1}}},conversation:{findUnique:async()=>{downstream.push("chat");return null}},paymentEvent:{findMany:async({where}:R)=>recorded.filter(r=>matches(r,where)),findFirst:async({where}:R)=>{if(auditReadFailure)throw Error("private host");return recorded.find(r=>matches(r,where))??null},findUnique:async({where}:R)=>recorded.find(r=>matches(r,where))??null,create:async({data}:R)=>{if(auditWriteFailure)throw Error("private db host");if(recorded.some(r=>r.providerEventId===data.providerEventId))throw {code:"P2002"};recorded.push(structuredClone(data));return data},upsert:async({create,update}:R)=>{const prior=recorded.find(r=>r.providerEventId===create.providerEventId);if(prior){Object.assign(prior,update);return prior}recorded.push(create);return create}},$transaction:async(fn:(tx:R)=>Promise<unknown>)=>fn(db)};
Object.assign(globalThis,{prisma:db});
installSyntheticPaymentProvider({
 create:async(body:R)=>{calls.push("stripe-create");providerBody=body;if(damageDuringProvider)lines=[];if(switchModeDuringProvider){providerMode="live";setSyntheticPaymentMode(providerMode);}return session},retrieve:async()=>{calls.push("stripe-retrieve");return session},expire:async()=>{calls.push("stripe-expire");},
 verify:async()=>{calls.push("paystack-verify");return transaction},initialize:async(_path:string,body:R)=>{if(_path.startsWith("/refund/")){calls.push("paystack-refund-read");return refundFixture}calls.push("paystack-initialize");providerBody=body;if(damageDuringProvider)lines=[];if(switchModeDuringProvider){providerMode="live";setSyntheticPaymentMode(providerMode);}return {reference:body.reference,authorization_url:"https://checkout.paystack.com/fixture"}}
});
const {createStripeCheckout,validatePaidSession}=await import("../lib/payments");const {createPaystackCheckout,confirmPaystackPayment,validatePaystackPayment}=await import("../lib/paystack-payments");
const expected={ownerId:"owner",amountCents:9000};

function commerce(delivery=false){
 reset();booking.id="noah_q";booking.fulfillment=delivery?"delivery":"collection";
 booking.totalCents=10000;booking.total=100;
 booking.aiAgentLog={source:"noah-commerce",quoteId:"q",vendorId:"v",fulfillment:booking.fulfillment,transportCents:delivery?1000:0,totalCents:10000,items:[{productId:"p",name:"Synthetic pack",unitCents:delivery?4500:5000,quantity:2}]};
 booking.pickup=delivery?{address:"Synthetic pickup",lat:-30,lng:30}:{address:"Synthetic store",fulfillment:"collection"};booking.dropoff=delivery?{address:"Synthetic dropoff",lat:-30.1,lng:30.1}:null;booking.aiAgentLog.route=delivery?{distanceMeters:1000,durationSeconds:100}:null;booking.aiAgentLog.testMode=true;
 lines=[{id:"noah_q:line:0",bookingId:"noah_q",productId:"p",vendorId:"v",nameSnapshot:"Synthetic pack",categorySnapshot:"GROCERY",unitCents:delivery?4500:5000,quantity:2,lineTotalCents:delivery?9000:10000}];session.metadata.bookingId=booking.id;
}
for(const provider of [createStripeCheckout,createPaystackCheckout]){
 test(provider.name+" rejects corrupt basket before claiming or contacting provider",async()=>{
  for(const corrupt of [
    ()=>{lines=[]},()=>{lines.push({...lines[0],id:"extra"})},()=>{lines[0].vendorId="other"},()=>{lines[0].quantity=1},
    ()=>{lines[0].lineTotalCents=1},()=>{lines[0].productId="other"},()=>{booking.aiAgentLog=null},
    ()=>{booking.aiAgentLog.quoteId="foreign"},()=>{booking.aiAgentLog.totalCents=9999},
    ()=>{booking.aiAgentLog.transportCents=1000},()=>{booking.total=99},()=>{booking.aiAgentLog.items[0].unitCents=4999}
  ]){
    commerce();corrupt();await assert.rejects(provider(booking.id,expected),/Order changed/);assert.deepEqual(calls,[]);assert.equal(booking.paymentProvider,null);
  }
 });
 test(provider.name+" accepts exact collected and delivered snapshots",async()=>{
  for(const delivery of [false,true]){commerce(delivery);await provider(booking.id,expected);assert.equal(calls.length,1);assert.equal(booking.paymentStatus,"PENDING");assert.equal(provider.name==="createStripeCheckout"?providerBody?.line_items[0].price_data.unit_amount:providerBody?.amount,9000)}
 });
 test(provider.name+" validates WhatsApp/legacy call without review",async()=>{
  commerce();lines=[];await assert.rejects(provider(booking.id),/Order changed/);assert.deepEqual(calls,[]);
 });
 test(provider.name+" unavailable snapshot read stays unknown without leaking database details",async()=>{
  commerce();readFailure=true;await assert.rejects(provider(booking.id,expected),{message:"Could not verify the confirmed basket. Try again shortly."});assert.deepEqual(calls,[]);
 });
 test(provider.name+" refuses to return a URL when snapshot changes during provider creation",async()=>{
  commerce();damageDuringProvider=true;await assert.rejects(provider(booking.id,expected),/Order changed/);assert.equal(calls.length,1);
 });
 test(provider.name+" rechecks lines after reservation and refuses damaged retries",async()=>{
  commerce();damageAfterClaim=true;await assert.rejects(provider(booking.id,expected),/Order changed/);assert.deepEqual(calls,[]);
  commerce();await provider(booking.id,expected);calls=[];lines=[];await assert.rejects(provider(booking.id,expected),/Order changed/);assert.deepEqual(calls,[]);
 });
}

function trip(){
 reset();booking.id="trip_q";booking.type="RIDE";booking.vendorId=null;booking.vendor=null;booking.fulfillment="delivery";
 booking.aiAgentLog={source:"transport",quoteId:"q",totalCents:10000,transportCents:10000,testMode:true};
 session.metadata.bookingId=booking.id;
}
for(const provider of [createStripeCheckout,createPaystackCheckout]){
 test(provider.name+" requires the original boolean mode for commerce and transport, including unreviewed calls",async()=>{
  for(const build of [commerce,trip])for(const patch of [undefined,"true",false,null]){
   build();booking.aiAgentLog.testMode=patch;await assert.rejects(provider(booking.id),/Payment mode changed|Order changed/);assert.deepEqual(calls,[]);assert.equal(booking.paymentProvider,null);
  }
 });
 test(provider.name+" rejects test quote with live/unset configuration and live quote with test configuration",async()=>{
  for(const build of [commerce,trip])for(const mode of ["live","unset","test"] as const){
   build();providerMode=mode;setSyntheticPaymentMode(mode);booking.aiAgentLog.testMode=mode!=="test";await assert.rejects(provider(booking.id,expected),mode==="unset"&&provider.name==="createPaystackCheckout"?/awaiting account configuration/:/Payment mode changed/);assert.deepEqual(calls,[]);assert.equal(booking.paymentProvider,null);
  }
 });
 test(provider.name+" accepts same-mode live quote in synthetic provider and rejects changed mode during provider initialization",async()=>{
  trip();providerMode="live";setSyntheticPaymentMode(providerMode);booking.aiAgentLog.testMode=false;session.livemode=true;session.id="cs_live_fixture";await provider(booking.id,expected);assert.equal(calls.length,1);
  trip();switchModeDuringProvider=true;await assert.rejects(provider(booking.id,expected),/Payment mode changed/);assert.equal(calls.length,1);
 });
 test(provider.name+" rechecks mode after reservation; transport cannot mutate reviewed mode",async()=>{
  trip();beforeClaim={aiAgentLog:{...booking.aiAgentLog,testMode:false}};await assert.rejects(provider(booking.id,expected),/Payment mode changed|Order changed/);assert.deepEqual(calls,[]);
 });
}
test("Stripe returns neither fresh nor reused session with mismatching provider livemode",async()=>{
 trip();session.livemode=true;await assert.rejects(createStripeCheckout(booking.id,expected));assert.equal(booking.stripeSessionId,null);assert.deepEqual(calls,["stripe-create"]);
 trip();await createStripeCheckout(booking.id,expected);session.livemode=true;calls=[];await assert.rejects(createStripeCheckout(booking.id));assert.deepEqual(calls,["stripe-retrieve"]);
});
test("Paystack unreviewed retry refuses a transaction from another domain",async()=>{
 trip();await createPaystackCheckout(booking.id,expected);transaction.domain="live";calls=[];await assert.rejects(createPaystackCheckout(booking.id));assert.deepEqual(calls,["paystack-verify"]);
});
test("confirmed Stripe and Paystack settlement mode must match quote independently of current configuration",async()=>{
 trip();booking.paymentProvider="stripe";booking.stripeSessionId=session.id;session.payment_status="paid";providerMode="live";setSyntheticPaymentMode(providerMode);
 assert.equal((await validatePaidSession(session as never,booking.id)).id,booking.id);
 session.livemode=true;await assert.rejects(validatePaidSession(session as never,booking.id),/Payment/);
 trip();booking.paymentProvider="paystack";booking.stripeSessionId=null;
 const prior={bookingId:booking.id,reference:"ref",mode:"test",amountCents:9000,currency:"ZAR"};
 const verified={reference:"ref",domain:"test",status:"success",amount:9000,currency:"ZAR",metadata:{bookingId:booking.id,userId:booking.userId},id:123};
 validatePaystackPayment(verified as never,prior as never,booking as never);
 assert.throws(()=>validatePaystackPayment({...verified,domain:"live"} as never,{...prior,mode:"live"} as never,booking as never),/Payment/);
});
test("tagged quote settlement requires explicit matched provider mode at mutation boundary",async()=>{
 const {markBookingPaid}=await import("../lib/payments");
 for(const mode of [undefined,"live","unknown"]){trip();booking.paymentProvider="stripe";await assert.rejects(markBookingPaid({bookingId:booking.id,mode:"webhook",provider:"stripe",verifiedPaymentMode:mode}),/original payment provider mode/);assert.equal(booking.paymentStatus,"UNPAID");assert.deepEqual(calls,[])}
 trip();booking.paymentProvider="paystack";await assert.rejects(markBookingPaid({bookingId:booking.id,mode:"webhook",provider:"stripe",verifiedPaymentMode:"test"}),/original payment provider mode/);assert.equal(booking.paymentStatus,"UNPAID");
});

test("wrong-mode paid webhook is an operator-review event, never a fulfilled order",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");
 trip();booking.paymentProvider="stripe";booking.stripeSessionId=session.id;session.livemode=true;session.payment_status="paid";
 const verdict=await handleStripeEvent({type:"checkout.session.completed",data:{object:session}} as never);
 assert.equal(verdict.status,"NEEDS_REVIEW");assert.equal(booking.paymentStatus,"UNPAID");assert.deepEqual(calls,[]);
 trip();booking.paymentProvider="paystack";attempt={id:"attempt",bookingId:booking.id,reference:"ref",currency:"ZAR",mode:"live",amountCents:9000};
 transaction={reference:"ref",domain:"live",status:"success",amount:9000,currency:"ZAR",metadata:{bookingId:booking.id,userId:booking.userId},id:123};
 await assert.rejects(confirmPaystackPayment("ref"),/Payment/);assert.equal(booking.paymentStatus,"UNPAID");assert.equal(recorded.length,1);assert.equal(recorded[0].status,"NEEDS_REVIEW");
});

function paidStripe(delivery=false){
 commerce(delivery);booking.paymentProvider="stripe";booking.stripeSessionId=session.id;booking.paymentStatus="PENDING";
 session.payment_status="paid";session.status="complete";session.payment_intent="pi_fixture";
}
function paidPaystack(delivery=false){
 commerce(delivery);booking.paymentProvider="paystack";booking.paymentStatus="PENDING";
 attempt={id:"attempt",bookingId:booking.id,reference:"ref",currency:"ZAR",mode:"test",amountCents:9000,status:"PENDING"};
 transaction={reference:"ref",domain:"test",status:"success",amount:9000,currency:"ZAR",metadata:{bookingId:booking.id,userId:booking.userId},id:123};
}
const reviewEvents=()=>recorded.filter(r=>r.type==="settlement.snapshot_review");
test("damaged Stripe basket records exact received charge for manual reconciliation before any paid write",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");
 paidStripe(true);lines=[];const verdict=await handleStripeEvent({id:"evt_fixture",type:"checkout.session.completed",data:{object:session}} as never);
 assert.equal(verdict.status,"NEEDS_REVIEW");assert.equal(writes,0);assert.equal(booking.paymentStatus,"PENDING");
 const rows=reviewEvents();assert.equal(rows.length,1);assert.equal(rows[0].provider,"stripe");assert.equal(rows[0].sessionId,session.id);assert.equal(rows[0].paymentIntentId,"pi_fixture");assert.equal(rows[0].amountCents,9000);assert.equal(rows[0].currency,"zar");assert.equal(rows[0].status,"NEEDS_REVIEW");
});
test("damaged Paystack basket records exact charge and does not pretend attempt or booking settled",async()=>{
 paidPaystack();lines[0].quantity=3;await assert.rejects(confirmPaystackPayment("ref"),/Payment.*review/i);
 assert.equal(writes,0);assert.equal(booking.paymentStatus,"PENDING");assert.equal(attempt!.status,"PENDING");
 const rows=reviewEvents();assert.equal(rows.length,1);assert.equal(rows[0].provider,"paystack");assert.equal(rows[0].paymentIntentId,"123");assert.equal(rows[0].amountCents,9000);assert.equal(rows[0].currency,"zar");assert.equal(rows[0].status,"NEEDS_REVIEW");
});
test("repaired lines do not auto-release held receipt or reopen checkout (both providers)",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");
 paidStripe();const original=structuredClone(lines);lines=[];const event={type:"checkout.session.completed",data:{object:session}};
 assert.equal((await handleStripeEvent(event as never)).status,"NEEDS_REVIEW");lines=original;reviewEvents()[0].status="IGNORED";calls=[];
 assert.equal((await handleStripeEvent(event as never)).status,"NEEDS_REVIEW");await assert.rejects(createStripeCheckout(booking.id),/review/i);assert.equal(writes,0);assert.deepEqual(calls,[]);assert.equal(reviewEvents().length,1);
 paidPaystack();const saved=structuredClone(lines);lines=[];await assert.rejects(confirmPaystackPayment("ref"),/review/i);lines=saved;calls=[];
 await assert.rejects(confirmPaystackPayment("ref"),/review/i);await assert.rejects(createPaystackCheckout(booking.id),/review/i);assert.equal(writes,0);assert.deepEqual(calls,["paystack-verify"]);assert.equal(reviewEvents().length,1);
});
test("unavailable snapshot or review read is retryable, not a durable mismatch or paid state",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");
 paidStripe();readFailure=true;await assert.rejects(handleStripeEvent({type:"checkout.session.completed",data:{object:session}} as never),/Try again/i);assert.equal(writes,0);assert.equal(reviewEvents().length,0);
 paidPaystack();auditReadFailure=true;await assert.rejects(confirmPaystackPayment("ref"),/Try again/i);assert.equal(writes,0);assert.equal(reviewEvents().length,0);assert.equal(attempt!.status,"PENDING");
});
test("damaged cancelled order retains provider receipt for refund review, never fabricates refund",async()=>{
 paidStripe();booking.status="CANCELLED";lines=[];const {handleStripeEvent}=await import("../lib/payments");
 const verdict=await handleStripeEvent({type:"checkout.session.completed",data:{object:session}} as never);assert.equal(verdict.status,"NEEDS_REVIEW");assert.equal(booking.status,"CANCELLED");assert.equal(booking.paymentStatus,"PENDING");assert.equal(reviewEvents()[0].amountCents,9000);assert.equal(writes,0);
 paidPaystack();booking.status="CANCELLED";booking.creditAppliedCents=0;lines=[];await assert.rejects(confirmPaystackPayment("ref"),/review/i);assert.equal(reviewEvents()[0].amountCents,9000);assert.equal(attempt!.status,"PENDING");assert.equal(writes,0);
});

test("verified provider reservation amount survives changed gross as a review, not a missing charge",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");
 paidStripe();booking.total=99;booking.totalCents=9900;
 assert.equal((await handleStripeEvent({type:"checkout.session.completed",data:{object:session}} as never)).status,"NEEDS_REVIEW");
 assert.equal(reviewEvents()[0].amountCents,9000);assert.equal(writes,0);
 paidPaystack();booking.total=99;booking.totalCents=9900;await assert.rejects(confirmPaystackPayment("ref"),/review/i);
 assert.equal(reviewEvents()[0].amountCents,9000);assert.equal(writes,0);
});

test("held Stripe refund is linked to the exact charge, never a fabricated paid order or reversal",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");paidStripe();lines=[];
 assert.equal((await handleStripeEvent({type:"checkout.session.completed",data:{object:session}} as never)).status,"NEEDS_REVIEW");
 const event={id:"evt_refund",type:"charge.refunded",data:{object:{id:"ch_fixture",payment_intent:"pi_fixture",livemode:false,currency:"zar",refunded:true,amount:9000,amount_refunded:9000}}};
 for(let i=0;i<2;i++){const outcome=await handleStripeEvent(event as never);assert.equal(outcome.status,"NEEDS_REVIEW");assert.equal(outcome.bookingId,booking.id);assert.match(outcome.detail??"",/fully refunded/)}
 const refunds=recorded.filter(r=>r.type==="settlement.snapshot_refund_review");assert.equal(refunds.length,1);assert.equal(refunds[0].amountCents,9000);assert.equal(refunds[0].bookingId,booking.id);assert.equal(writes,0);assert.equal(booking.paymentStatus,"PENDING");
 const partial={...event,id:"evt_partial",data:{object:{...event.data.object,refunded:false,amount_refunded:100}}};assert.match((await handleStripeEvent(partial as never)).detail??"",/partial/);
});
test("held Paystack refund read retains pending and completed provider observations without posting a ledger",async()=>{
 const {handlePaystackWebhook}=await import("../lib/paystack-payments");paidPaystack();lines=[];await assert.rejects(confirmPaystackPayment("ref"),/review/i);
 refundFixture={id:456,transaction:{id:123},amount:9000,currency:"ZAR",domain:"test",status:"pending"};
 const event={event:"refund.pending",data:{id:456}};
 assert.equal((await handlePaystackWebhook(event) as R).fullRefundObserved,false);
 refundFixture.status="processed";
 for(let i=0;i<2;i++)assert.equal((await handlePaystackWebhook({...event,event:"refund.processed"}) as R).fullRefundObserved,true);
 const refunds=recorded.filter(r=>r.type==="settlement.snapshot_refund_review");assert.equal(refunds.length,2);assert.equal(refunds[1].bookingId,booking.id);assert.equal(refunds[1].amountCents,9000);assert.equal(writes,0);assert.equal(attempt!.status,"PENDING");assert.equal(booking.paymentStatus,"PENDING");
});

test("review receipt persistence failure does not acknowledge a charge or permit payment",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");paidStripe();lines=[];auditWriteFailure=true;
 await assert.rejects(handleStripeEvent({type:"checkout.session.completed",data:{object:session}} as never),/Try again/i);assert.equal(writes,0);assert.equal(reviewEvents().length,0);
 paidPaystack();lines=[];auditWriteFailure=true;await assert.rejects(confirmPaystackPayment("ref"),/Try again/i);assert.equal(attempt!.status,"PENDING");assert.equal(writes,0);
});
test("valid original test snapshot still records a terminal sandbox receipt exactly once",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");paidStripe();const event={type:"checkout.session.completed",data:{object:session}};
 assert.equal((await handleStripeEvent(event as never)).status,"PROCESSED");assert.equal(booking.paymentStatus,"TEST_PAID");assert.equal(writes,1);
 assert.equal((await handleStripeEvent(event as never)).status,"PROCESSED");assert.equal(writes,1);assert.equal(reviewEvents().length,0);
 paidPaystack();assert.equal((await confirmPaystackPayment("ref")).paymentStatus,"paid");assert.equal(booking.paymentStatus,"TEST_PAID");
 await confirmPaystackPayment("ref");assert.equal(writes,1);assert.equal(reviewEvents().length,0);
});
test("concurrent gross drift between final verification and paid write stays held",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");paidStripe();beforeClaim={totalCents:9900,total:99};
 const outcome=await handleStripeEvent({type:"checkout.session.completed",data:{object:session}} as never);
 assert.equal(outcome.status,"NEEDS_REVIEW");assert.equal(writes,0);assert.equal(booking.paymentStatus,"PENDING");assert.equal(reviewEvents()[0].amountCents,9000);
});

test("verified test receipts are terminal sandbox evidence, never paid or dispatched",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");
 for (const provider of ["stripe","paystack"]) {
  if(provider==="stripe")paidStripe(true);else paidPaystack(true);
  Object.assign(booking,{dispatchReady:true,paidAt:null,dispatchOpenedAt:null,merchantStatus:"AWAITING_PAYMENT",pickupCode:"123456",otpCode:"654321",orderLines:lines});
  const observe=async()=>provider==="stripe"?handleStripeEvent({id:"evt_test",type:"checkout.session.completed",data:{object:session}} as never):confirmPaystackPayment("ref");
  await observe();
  assert.equal(booking.paymentStatus,"TEST_PAID");assert.equal(booking.status,"PENDING");
  assert.equal(booking.dispatchReady,false);assert.equal(booking.paidAt,null);assert.equal(booking.dispatchOpenedAt,null);
  assert.equal(booking.merchantStatus,"AWAITING_PAYMENT");assert.equal(booking.pickupCode,null);assert.equal(booking.otpCode,null);
  assert.deepEqual(downstream,[]);assert.equal(writes,1);
  await observe();assert.equal(writes,1);assert.deepEqual(downstream,[]);
  calls=[];await assert.rejects((provider==="stripe"?createStripeCheckout:createPaystackCheckout)(booking.id),/test|closed|settled/i);assert.deepEqual(calls,[]);
 }
});
test("test receipt on cancelled order never triggers an automatic live refund",async()=>{
 const {handleStripeEvent}=await import("../lib/payments");
 paidStripe();booking.status="CANCELLED";
 const r=await handleStripeEvent({id:"evt_test_cancel",type:"checkout.session.completed",data:{object:session}} as never);
 assert.equal(r.status,"PROCESSED");assert.equal(booking.status,"CANCELLED");assert.equal(booking.paymentStatus,"TEST_PAID");
 paidPaystack();booking.status="CANCELLED";const pay=await confirmPaystackPayment("ref");
 assert.equal(pay.testMode,true);assert.equal(booking.status,"CANCELLED");assert.equal(booking.paymentStatus,"TEST_PAID");
 assert.deepEqual(calls,["paystack-verify"]);assert.deepEqual(downstream,[]);
});

test("sandbox receipt handlers never enter ledger, reward, notification, chat, dispatch or refund models",async()=>{
 const original=(globalThis as unknown as {prisma:typeof db}).prisma;
 const forbidden:string[]=[];
 const allowed=new Set(["booking","paystackAttempt","orderLine","paymentEvent","bookingEvent","$transaction"]);
 Object.assign(globalThis,{prisma:new Proxy(original,{get(target,key,receiver){if(typeof key==="string"&&!allowed.has(key)){forbidden.push(key);throw new Error("Unexpected commercial model "+key)}return Reflect.get(target,key,receiver)}})});
 try{
  const {handleStripeEvent}=await import("../lib/payments");
  paidStripe(true);booking.orderLines=lines;
  await handleStripeEvent({type:"checkout.session.completed",data:{object:session}} as never);
  assert.equal(booking.paymentStatus,"TEST_PAID");
  const refunded={id:"evt_test_refund",type:"charge.refunded",livemode:false,data:{object:{id:"ch_fixture",payment_intent:"pi_fixture",livemode:false,currency:"zar",refunded:true,amount:9000,amount_refunded:9000}}};
  const wrong={...refunded,data:{object:{...refunded.data.object,livemode:true}}};
  assert.equal((await handleStripeEvent(wrong as never)).status,"NEEDS_REVIEW");assert.equal(booking.paymentStatus,"TEST_PAID");
  assert.equal((await handleStripeEvent(refunded as never)).status,"PROCESSED");assert.equal(booking.paymentStatus,"TEST_REFUNDED");
  assert.equal((await handleStripeEvent(refunded as never)).status,"PROCESSED");
  const {requestRefund}=await import("../lib/recovery");
  assert.equal(await requestRefund(booking.id,"pi_fixture","synthetic test receipt"),false);
  const ledger=await import("../lib/ledger");
  assert.equal(await ledger.postSettlement(booking.id),0);assert.equal(await ledger.postCompletion(booking.id),0);
  assert.equal(await ledger.postFullRefundReversal(booking.id),0);
  assert.deepEqual(forbidden,[]);assert.deepEqual(calls,[]);
 }finally{Object.assign(globalThis,{prisma:original});}
});
