import {syntheticReservedRewardRows} from "./support/synthetic-reward-reservation";
import assert from "node:assert/strict";
import test, { after, mock } from "node:test";
import { setSyntheticPaymentMode } from "./support/synthetic-payment-provider";
Object.assign(process.env,{NODE_ENV:"test",NEXT_PUBLIC_SUPABASE_URL:"https://project.supabase.invalid",NEXT_PUBLIC_SUPABASE_ANON_KEY:"synthetic",ENTERPRISE_DEMO:"true"});
setSyntheticPaymentMode("test");
// All calls through this route-level test are synthetic. No real provider or auth networking.
let unexpectedNetwork=0;
globalThis.fetch=async()=>{unexpectedNetwork++;throw new Error("Unexpected outbound request in checkout route fixture")};
after(()=>assert.equal(unexpectedNetwork,0));
// Dynamic Prisma/provider fault fixtures intentionally contain malformed fields.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row=Record<string,any>;
const original={id:"order",userId:"local-A",type:"GROCERY",status:"PENDING",paymentStatus:"UNPAID",vendorId:"vendor",currency:"zar",total:100,totalCents:10000,creditAppliedCents:1000,paymentProvider:null,stripeSessionId:null};
let booking:Row, vendor:Row|null, attempt:Row, session:Row, result:Row, opened:Row;let creates=0, verifies=0, settles=0;let basketLines:Row[]=[];let reviewReceipts:Row[]=[];let heldReview=false;let provider="paystack";
function reset(){booking={...original};vendor={id:"vendor",proposalOnly:false,approvalStatus:"APPROVED"};attempt={id:"a",bookingId:"order",reference:"ref-A",amountCents:9000,currency:"ZAR",mode:"test",checkoutUrl:"https://checkout.paystack.com/synthetic"};session={id:"cs_test_synthetic",url:"https://checkout.stripe.com/c/pay/synthetic",metadata:{bookingId:"order",userId:"local-A"},amount_total:9000,currency:"zar",livemode:false,status:"open",payment_status:"unpaid"};result={bookingId:"order",bookingStatus:"PENDING",paymentStatus:"pending",testMode:true};opened={url:attempt.checkoutUrl,reference:attempt.reference,testMode:true};creates=verifies=settles=0;basketLines=[];reviewReceipts=[];heldReview=false;provider="paystack"}
reset();
const prisma={rewardEntry:{findMany:async({where}:Row)=>syntheticReservedRewardRows(where,"local-A",booking.id,1000)},user:{findFirst:async({where}:Row)=>({id:where.supabaseId==="A"?"local-A":"local-B",supabaseId:where.supabaseId,email:"synthetic@example.invalid",name:"synthetic",phone:"",role:"USER"})},booking:{findUnique:async()=>structuredClone(booking)},vendor:{findUnique:async()=>vendor},orderLine:{findMany:async()=>structuredClone(basketLines)},paymentEvent:{findFirst:async()=>heldReview?{id:"held"}:null,upsert:async()=>({}),create:async({data}:Row)=>{reviewReceipts.push(structuredClone(data));return data}},paystackAttempt:{findUnique:async()=>({...attempt,booking:structuredClone(booking)})},$queryRaw:async()=>[{count:1,windowEnd:new Date(Date.now()+60000)}],$executeRaw:async()=>0};
Object.assign(globalThis,{prisma,supabaseAuth:{fromToken:async(token:string)=>({id:token==="header.A.signature"?"A":"B",email:"synthetic@example.invalid",emailConfirmed:true})},stripe:{checkout:{sessions:{retrieve:async()=>{verifies++;return session}}}}});
// Fault-inject the response of the payment coordinator to test defense in depth
// at the HTTP boundary. The real coordinators are tested independently in
// persisted-commerce-payment and reviewed-provider-attempts. Identity,
// environment, Prisma query logic, amount/mode validation and NextResponse
// all run unchanged in this suite.
const paymentModule=await import("../lib/payments");
mock.module("../lib/payments",{namedExports:{...paymentModule,
  createStripeCheckout:async()=>{creates++;booking.paymentProvider="stripe";booking.paymentStatus="PENDING";booking.stripeSessionId=session.id;return {session,reused:false}},
  markBookingPaid:async()=>{settles++;return booking}
}});
mock.module("../lib/paystack-payments",{namedExports:{
  createPaystackCheckout:async()=>{creates++;booking.paymentProvider="paystack";booking.paymentStatus="PENDING";return opened},
  confirmPaystackPayment:async()=>{verifies++;return result}
}});

const checkout=await import("../app/api/checkout/route"),paystack=await import("../app/api/checkout/paystack/confirm/route"),stripe=await import("../app/api/checkout/confirm/route");
const req=(path:string,body?:Row,actor="A")=>new Request("https://nowww.invalid"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer header."+actor+".signature","x-nowww-auth-mode":"bearer","content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
const open=(body:Row={bookingId:"order",expectedAmountCents:9000},q="?scope=self")=>{process.env.PAYMENT_PROVIDER=provider;return checkout.POST(req("/api/checkout"+q,{...body,provider}))};
const verifyPay=(q="?reference=ref-A&bookingId=order&scope=self")=>paystack.GET(req("/api/checkout/paystack/confirm"+q));
const verifyStripe=(q="?session_id=cs_test_synthetic&bookingId=order&scope=self")=>stripe.GET(req("/api/checkout/confirm"+q));
test("scope self checkout refuses stale displayed amount, invalid whole cents, wrong owner or missing vendor before provider",async()=>{
 for(const value of [8999,9000.5,undefined,"9000"]){reset();const r=await open({bookingId:"order",expectedAmountCents:value});assert.ok([400,409].includes(r.status));assert.equal(creates,0)}
 reset();booking.userId="local-B";assert.equal((await open()).status,404);assert.equal(creates,0);
 reset();vendor=null;assert.equal((await open()).status,409);assert.equal(creates,0);
 reset();booking.id="wrong";assert.equal((await open()).status,404);assert.equal(creates,0);
});
test("exact native Paystack and Stripe checkout receipt binds reviewed amount, owner and provider attempt",async()=>{
 for(const mode of ["paystack","stripe"]){reset();provider=mode;const r=await open();assert.equal(r.status,200);assert.match(r.headers.get("cache-control")||"",/private.*no-store/);const p=await r.json();assert.equal(p.scope,"self");assert.equal(p.ownerId,"local-A");assert.equal(p.authSubject,"A");assert.equal(p.bookingId,"order");assert.equal(p.amountCents,9000);assert.equal(p.currency,"ZAR");assert.equal(p.provider,mode);assert.equal(p.testMode,true);assert.equal(mode==="paystack"?p.reference:p.sessionId,mode==="paystack"?"ref-A":"cs_test_synthetic");assert.equal(creates,1)}
});
test("wrong reference, changed amount, mode or mismatched Stripe metadata never returns a checkout address",async()=>{
 for(const override of [{reference:"other"},{amountCents:8000},{mode:"live"}]){reset();Object.assign(attempt,override);assert.equal((await open()).status,409);assert.equal(creates,1)}
 reset();provider="stripe";session.metadata.userId="local-B";assert.equal((await open()).status,409);
 reset();provider="stripe";session.amount_total=1;assert.equal((await open()).status,409);
 reset();provider="demo";assert.equal((await open()).status,409);assert.equal(settles,0);
});
test("Paystack confirmation binds exact persisted booking and reference before provider call",async()=>{
 reset();booking.paymentProvider="paystack";
 for(const q of ["?reference=ref-B&bookingId=order&scope=self","?reference=ref-A&bookingId=wrong&scope=self","?reference=ref-A&reference=other&bookingId=order&scope=self"]){assert.ok([400,404].includes((await verifyPay(q)).status));assert.equal(verifies,0)}
 reset();booking.paymentProvider="stripe";assert.equal((await verifyPay()).status,404);assert.equal(verifies,0);
 reset();booking.paymentProvider="paystack";const r=await verifyPay();assert.equal(r.status,200);assert.match(r.headers.get("cache-control")||"",/no-store/);const p=await r.json();assert.equal(p.scope,"self");assert.equal(p.ownerId,"local-A");assert.equal(p.authSubject,"A");assert.equal(p.reference,"ref-A");assert.equal(p.provider,"paystack");assert.equal(p.amountCents,9000);assert.equal(p.paymentStatus,"pending");
 reset();booking.paymentProvider="paystack";result.bookingId="other";assert.equal((await verifyPay()).status,502);
});
test("Stripe self confirmation verifies persisted session and amount before returning or settling",async()=>{
 reset();booking.paymentProvider="stripe";booking.stripeSessionId="cs_test_synthetic";
 assert.equal((await verifyStripe("?session_id=other&bookingId=order&scope=self")).status,404);assert.equal(verifies,0);
 assert.equal((await verifyStripe("?session_id=cs_test_synthetic&bookingId=other&scope=self")).status,404);assert.equal(verifies,0);
 const r=await verifyStripe();assert.equal(r.status,200);const p=await r.json();assert.equal(p.authSubject,"A");assert.equal(p.ownerId,"local-A");assert.equal(p.sessionId,"cs_test_synthetic");assert.equal(p.amountCents,9000);assert.equal(p.provider,"stripe");assert.equal(p.paymentStatus,"unpaid");
 session.payment_status="paid";session.amount_total=1;assert.equal((await verifyStripe()).status,502);assert.equal(settles,0);assert.equal(reviewReceipts.length,1);assert.equal(reviewReceipts[0].bookingId,"order");assert.equal(reviewReceipts[0].amountCents,1);assert.equal(reviewReceipts[0].status,"NEEDS_REVIEW");
});

test("checkout HTTP refuses damaged deterministic commerce rows before legacy demo or scoped provider",async()=>{
 for(const mode of ["paystack","stripe","demo"]){
  reset();provider=mode;booking.id="noah_q";booking.fulfillment="collection";booking.aiAgentLog={source:"noah-commerce",quoteId:"q",vendorId:"vendor",fulfillment:"collection",transportCents:0,totalCents:10000,items:[{productId:"p",name:"Synthetic",quantity:2,unitCents:5000}]};
  const response=await open(mode==="demo"?{bookingId:"noah_q"}:{bookingId:"noah_q",expectedAmountCents:9000},mode==="demo"?"":"?scope=self");
  assert.equal(response.status,409);assert.equal(creates,0);assert.equal(settles,0);assert.equal((await response.json()).url,undefined);
 }
});
function modeTrip(testMode:unknown=true){
 reset();booking.id="trip_q";booking.type="RIDE";booking.vendorId=null;booking.fulfillment="delivery";booking.aiAgentLog={source:"transport",quoteId:"q",testMode};session.metadata.bookingId=booking.id;attempt.bookingId=booking.id;result.bookingId=booking.id;
}
test("checkout HTTP rejects mismatching configured mode and demo settlement before provider",async()=>{
 for(const mode of ["paystack","stripe","demo"]){
  modeTrip(mode==="demo"?true:false);provider=mode;
  const response=await open(mode==="demo"?{bookingId:"trip_q"}:{bookingId:"trip_q",expectedAmountCents:9000},mode==="demo"?"":"?scope=self");
  assert.equal(response.status,409);assert.equal(creates,0);assert.equal(settles,0);
 }
});
test("checkout HTTP refuses a provider receipt disagreeing with original mode",async()=>{
 for(const mode of ["paystack","stripe"]){
  modeTrip();provider=mode;opened.testMode=false;attempt.mode="live";session.livemode=true;
  const response=await open({bookingId:"trip_q",expectedAmountCents:9000});assert.equal(response.status,409);assert.equal(creates,1);assert.equal((await response.json()).url,undefined);
 }
});
test("payment return HTTP refuses inconsistent test/live mode for pending attempts",async()=>{
 modeTrip();booking.paymentProvider="stripe";booking.stripeSessionId=session.id;session.livemode=true;
 assert.equal((await verifyStripe("?session_id=cs_test_synthetic&bookingId=trip_q&scope=self")).status,502);assert.equal(settles,0);
 modeTrip();booking.paymentProvider="paystack";result.testMode=false;attempt.mode="live";
 assert.equal((await verifyPay("?reference=ref-A&bookingId=trip_q&scope=self")).status,502);assert.equal(settles,0);
});

test("checkout HTTP refuses a valid-looking basket with a durable settlement hold",async()=>{
 reset();booking.id="noah_q";booking.fulfillment="collection";booking.aiAgentLog={source:"noah-commerce",quoteId:"q",testMode:true,vendorId:"vendor",fulfillment:"collection",transportCents:0,totalCents:10000,items:[{productId:"p",name:"Synthetic",quantity:2,unitCents:5000}]};
 basketLines=[{id:"noah_q:line:0",bookingId:"noah_q",productId:"p",vendorId:"vendor",nameSnapshot:"Synthetic",categorySnapshot:"GROCERY",quantity:2,unitCents:5000,lineTotalCents:10000}];heldReview=true;
 const response=await open({bookingId:"noah_q",expectedAmountCents:9000});assert.equal(response.status,409);assert.equal(creates,0);assert.equal(settles,0);assert.match((await response.json()).error,/review/i);
});
