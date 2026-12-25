import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { createHmac } from "node:crypto";

// `unknown` rather than `any`: the fake reads these rows through its own
// matcher, so every access is already deliberate and none of them needs the
// escape hatch.
type Row = Record<string, unknown>;
/**
 * Arguments a fake model method receives. Each member is itself a row, which is
 * what lets the fake destructure `where`, `data` and the rest without `any`.
 */
type Args = { where: Row; data: Row; include: Row; create: Row; update: Row };
// The reference is read as a string all over this suite, so it is declared as one.
let booking: Row, attempt: Row | null, transaction: Row & { reference: string }, refund: Row;
let calls: Array<{path:string;body?:Row}>, events: Row[], ledger: Row[];
let verifyFailure = false, refundTimeout = false, cancelDuringVerification = false;
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key,value]) => {
    if(key === "paymentEvents") return !events.some(e=>e.bookingId===row.id&&matches(e,(value as Row).none as Row));
    if(key === "OR") return (value as Row[]).some((x)=>matches(row,x));
    if(value && typeof value === "object" && !Array.isArray(value)) {
      const op = value as Row;
      if(op.in) return (op.in as unknown[]).includes(row[key]);
      if(op.notIn) return !(op.notIn as unknown[]).includes(row[key]);
    }
    return row[key] === value;
  });
}
const db: Row = {
 booking: {
  findUnique: async(args?:{select?:Row})=>structuredClone(args?.select?.paymentEvents?{...booking,paymentEvents:events,paystackAttempt:attempt}:booking),
  updateMany: async({where,data}:Args)=>{if(!matches(booking,where))return {count:0};Object.assign(booking,data);return {count:1};},
 },
 paystackAttempt: {
  findUnique:async({where,include}:Args)=>attempt && matches(attempt,where) ? {...structuredClone(attempt),...(include?.booking?{booking:structuredClone(booking)}:{})} : null,
  create:async({data}:Args)=>{if(attempt)throw Object.assign(Error(),{code:"P2002"});attempt={id:"attempt",createdAt:new Date(),refundStatus:null,refundId:null,transactionId:null,checkoutUrl:null,status:"INITIALIZING",...data};return structuredClone(attempt);},
  update:async({data}:Args)=>{Object.assign(attempt!,data);return structuredClone(attempt);},
  updateMany:async({where,data}:Args)=>{if(!attempt||!matches(attempt,where))return {count:0};Object.assign(attempt,data);return {count:1};},
 },
 paymentEvent:{findFirst:async({where}:Args)=>events.find(row=>matches(row,where))??null,findMany:async({where}:Args)=>events.filter(row=>matches(row,where)),findUnique:async({where}:Args)=>events.find(row=>matches(row,where))??null,create:async({data}:Args)=>{if(events.some(row=>row.providerEventId===data.providerEventId))throw Object.assign(Error(),{code:"P2002"});events.push({...data});return data},updateMany:async({where,data}:Args)=>{const found=events.filter(e=>matches(e,where));found.forEach(e=>Object.assign(e,data));return {count:found.length};},upsert:async({where,create,update}:Args)=>{const old=events.find(e=>e.providerEventId===where.providerEventId);if(old)Object.assign(old,update);else events.push(create);return old||create;}},
 bookingEvent:{create:async()=>({})},
 ledgerEntry:{findMany:async()=>[],createMany:async({data}:Args)=>{const rows=data as unknown as Row[];ledger.push(...rows);return {count:rows.length};}},
 user:{findUnique:async()=>({id:"customer",email:"buyer@example.invalid",name:"Buyer",phone:"+27821111111",role:"USER"})},
 vendor:{findUnique:async()=>null},
 notification:{create:async()=>({id:"notice"})},
 pushDevice:{findMany:async()=>[]},
 driver:{findMany:async()=>[]},
};
db.$transaction=async(fn: (db:Row)=>unknown)=>fn(db);
Object.assign(globalThis,{prisma:db});
globalThis.fetch=(async(input: string|URL|Request,init?:RequestInit)=>{
 const url=new URL(String(input)),path=url.pathname+url.search;
 assert.equal(url.origin,"https://api.paystack.co");
 const body=init?.body?JSON.parse(String(init.body)):undefined;
 calls.push({path,body});
 let data:unknown;
 if(path==="/transaction/initialize")data={authorization_url:"https://checkout.paystack.com/isolated",reference:body.reference};
 else if(path.startsWith("/transaction/verify/")){if(verifyFailure)throw Error("timeout");if(cancelDuringVerification)booking.status="CANCELLED";data=transaction;}
 else if(path==="/refund"){if(refundTimeout)throw Error("timeout");data=refund;}
 else if(path.startsWith("/refund?"))data=[refund];
 else if(path.startsWith("/refund/"))data=refund;
 else throw Error("Unexpected provider request");
 return new Response(JSON.stringify({status:true,data}),{status:200,headers:{"content-type":"application/json"}});
}) as typeof fetch;
const payments=await import("../lib/paystack-payments");
const api=await import("../lib/paystack");
const env=await import("../lib/env");
const webhook=await import("../app/api/webhooks/paystack/route");
const confirm=await import("../app/api/checkout/paystack/confirm/route");
const {safeCheckoutUrl}=await import("../lib/checkout-url");
beforeEach(()=>{
 Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true",PAYMENT_PROVIDER:"paystack",PAYSTACK_SECRET_KEY:"sk_test_isolated",PAYSTACK_LIVE_ENABLED:"false",NEXT_PUBLIC_APP_URL:"https://nowww.co.za"});
 delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;delete process.env.VERCEL_ENV;
 booking={id:"booking",userId:"customer",type:"GROCERY",status:"PENDING",paymentStatus:"UNPAID",paymentProvider:null,stripeSessionId:null,stripePaymentIntentId:null,total:170,totalCents:17000,creditAppliedCents:0,currency:"zar",vendor:null,vendorId:null,user:{email:"buyer@example.invalid"},orderLines:[],aiAgentLog:{},dispatchReady:false};
 attempt=null;calls=[];events=[];ledger=[];verifyFailure=false;refundTimeout=false;cancelDuringVerification=false;
 transaction={id:123,reference:payments.paystackReference("booking","test"),status:"success",amount:17000,currency:"ZAR",domain:"test",metadata:{bookingId:"booking",userId:"customer"}};
 refund={id:456,transaction:123,status:"pending",amount:17000,currency:"ZAR",domain:"test"};
});
test("Paystack live checkout stays disabled until explicitly activated",()=>{
 assert.equal(env.hasPayments(),true);process.env.PAYSTACK_SECRET_KEY="sk_live_isolated";assert.equal(env.hasPayments(),false);
 process.env.PAYSTACK_LIVE_ENABLED="true";assert.equal(env.hasPayments(),true);
 delete process.env.PAYSTACK_SECRET_KEY;assert.equal(env.hasPayments(),false);
});
test("checkout initializes exact stored ZAR cents once; retries reuse the persisted reference",async()=>{
 const first=await payments.createPaystackCheckout("booking");
 assert.equal(first.testMode,true);assert.equal(calls[0].body?.amount,17000);assert.equal(calls[0].body?.currency,"ZAR");
 assert.equal(Object.hasOwn(calls[0].body!, "channels"), false, "hosted checkout must not restrict eligible wallet methods");
 assert.equal(booking.paymentStatus,"PENDING");transaction.status="pending";
 const second=await payments.createPaystackCheckout("booking");assert.equal(second.reference,first.reference);assert.equal(second.reused,true);
 assert.equal(calls.filter(c=>c.path==="/transaction/initialize").length,1);
 verifyFailure=true;await assert.rejects(payments.createPaystackCheckout("booking"));
 assert.equal(calls.filter(c=>c.path==="/transaction/initialize").length,1);
});
test("proposal merchants, Stripe orders and invalid amounts cannot create a Paystack checkout",async()=>{
 booking.vendor={proposalOnly:true,approvalStatus:"APPROVED"};await assert.rejects(payments.createPaystackCheckout("booking"));
 booking.vendor=null;booking.stripeSessionId="cs_old";await assert.rejects(payments.createPaystackCheckout("booking"));
 booking.stripeSessionId=null;booking.totalCents=0;await assert.rejects(payments.createPaystackCheckout("booking"));assert.equal(calls.length,0);
});
test("only verified matching test payments record sandbox receipts, and replay never posts the commercial ledger",async()=>{
 await payments.createPaystackCheckout("booking");
 await payments.confirmPaystackPayment(String(transaction.reference));assert.equal(booking.paymentStatus,"TEST_PAID");
 const count=ledger.length;assert.equal(count,0);await payments.confirmPaystackPayment(String(transaction.reference));assert.equal(ledger.length,count);
 assert.equal(events.filter(e=>e.type==="charge.test_success").length,1);
});
test("mismatched amount, currency, mode, owner and reference never settle",async()=>{
 await payments.createPaystackCheckout("booking");
 for(const patch of [{amount:1},{currency:"NGN"},{domain:"live"},{metadata:{bookingId:"booking",userId:"other"}},{reference:"other"}]) {
  const bad={...transaction,...patch};assert.throws(()=>payments.validatePaystackPayment(bad as never,attempt as never,booking as never));
 }
 transaction.amount=1;await assert.rejects(payments.confirmPaystackPayment(String(transaction.reference)));assert.equal(booking.paymentStatus,"PENDING");assert.equal(events[0].status,"NEEDS_REVIEW");
});
test("pending transactions and anonymous confirmation do not mark an order paid",async()=>{
 await payments.createPaystackCheckout("booking");transaction.status="pending";
 assert.equal((await payments.confirmPaystackPayment(String(transaction.reference))).paymentStatus,"pending");assert.equal(booking.paymentStatus,"PENDING");
 assert.equal((await confirm.GET(new Request("http://localhost/api/checkout/paystack/confirm?reference="+String(transaction.reference)))).status,401);
});
test("a failed or abandoned attempt is reported as failed, and nothing is written",async()=>{
 // Display only: the customer is told the attempt did not go through instead
 // of being left to wait, but the order and the attempt are not touched.
 await payments.createPaystackCheckout("booking");
 for(const status of ["failed","abandoned"]){
  transaction.status=status;
  const before=JSON.stringify({booking,attempt,events,ledger});
  assert.equal((await payments.confirmPaystackPayment(String(transaction.reference))).paymentStatus,"failed");
  assert.equal(JSON.stringify({booking,attempt,events,ledger}),before);
 }
 transaction.status="ongoing";
 assert.equal((await payments.confirmPaystackPayment(String(transaction.reference))).paymentStatus,"pending");
});
test("signed webhooks reject tampering and verify the transaction independently",async()=>{
 await payments.createPaystackCheckout("booking");const payload=JSON.stringify({event:"charge.success",data:{reference:String(transaction.reference),amount:1}});
 const signature=createHmac("sha512",process.env.PAYSTACK_SECRET_KEY!).update(payload).digest("hex");
 assert.equal(api.validPaystackSignature(payload,signature),true);assert.equal(api.validPaystackSignature(payload+" ",signature),false);
 const req=(signature:string)=>new Request("http://localhost/api/webhooks/paystack",{method:"POST",headers:{"x-paystack-signature":signature},body:payload});
 assert.equal((await webhook.POST(req("invalid"))).status,400);assert.equal(booking.paymentStatus,"PENDING");
 assert.equal((await webhook.POST(req(signature))).status,200);assert.equal(booking.paymentStatus,"TEST_PAID");assert.equal(ledger.length,0);
});
const liveFixture=()=>{process.env.PAYSTACK_SECRET_KEY="sk_live_isolated";process.env.PAYSTACK_LIVE_ENABLED="true";transaction.domain="live";transaction.reference=payments.paystackReference("booking","live");refund.domain="live";};
test("pending refunds never appear completed and concurrent requests do not duplicate the refund",async()=>{
 liveFixture();await payments.createPaystackCheckout("booking");await payments.confirmPaystackPayment(String(transaction.reference));
 await Promise.all([payments.requestPaystackRefund("booking"),payments.requestPaystackRefund("booking")]);
 assert.equal(calls.filter(c=>c.path==="/refund").length,1);assert.equal(booking.paymentStatus,"PAID");
 refund.status="processed";assert.equal(await payments.requestPaystackRefund("booking"),true);assert.equal(booking.paymentStatus,"REFUNDED");
 assert.equal(events.filter(e=>e.type==="refund.processed").length,1);
 assert.equal(events.find(e=>e.type==="refund.processed")?.detail,"Verified full live refund.");
});
test("uncertain refund responses are reconciled instead of submitted again",async()=>{
 liveFixture();await payments.createPaystackCheckout("booking");await payments.confirmPaystackPayment(String(transaction.reference));
 refundTimeout=true;await assert.rejects(payments.requestPaystackRefund("booking"));
 assert.equal(attempt?.refundStatus,"unknown");
 assert.equal(events.filter(e=>e.type==="refund.unconfirmed"&&e.status==="NEEDS_REVIEW").length,1);
 refundTimeout=false;refund.status="processed";assert.equal(await payments.requestPaystackRefund("booking"),true);
 assert.equal(events.filter(e=>e.status==="NEEDS_REVIEW").length,0);
 assert.equal(calls.filter(c=>c.path==="/refund").length,1);
});
test("a timeout after the verified refund cannot reopen Ops review", async t => {
  liveFixture();await payments.createPaystackCheckout("booking");
  await payments.confirmPaystackPayment(transaction.reference);
  let posts = 0;
  t.mock.method(globalThis, "fetch", async (input: string) => {
    assert.equal(new URL(input).pathname, "/refund");
    posts++;
    refund.status = "processed";
    await payments.reconcilePaystackRefund(attempt as never, refund as never);
    throw new Error("original POST timed out after webhook settlement");
  });
  assert.equal(await payments.requestPaystackRefund("booking"), true);
  assert.equal(posts, 1);
  assert.equal(booking.paymentStatus, "REFUNDED");
  assert.equal(attempt?.refundStatus, "processed");
  assert(!events.some(e => e.status === "NEEDS_REVIEW"));
});
test("payment after cancellation is refunded without reopening fulfillment",async()=>{
 liveFixture();await payments.createPaystackCheckout("booking");booking.status="CANCELLED";refund.status="processed";
 await payments.confirmPaystackPayment(String(transaction.reference));assert.equal(booking.status,"CANCELLED");assert.equal(booking.dispatchReady,false);assert.equal(booking.paymentStatus,"REFUNDED");
});
test("partial or unrelated refunds are flagged and cannot mark the booking refunded",async()=>{
 liveFixture();await payments.createPaystackCheckout("booking");await payments.confirmPaystackPayment(String(transaction.reference));
 refund.amount=1;await assert.rejects(payments.reconcilePaystackRefund(attempt as never,refund as never));assert.equal(booking.paymentStatus,"PAID");
 assert.ok(events.some(e=>e.type==="refund.mismatch"&&e.status==="NEEDS_REVIEW"));
});
test("checkout navigation accepts only the matching provider's secure domain",()=>{
 assert.equal(safeCheckoutUrl("https://checkout.paystack.com/abc","paystack"),"https://checkout.paystack.com/abc");
 for(const url of ["http://checkout.paystack.com/abc","https://checkout.paystack.com.evil.invalid/a","https://checkout.stripe.com/a","https://user@checkout.paystack.com/a"])assert.throws(()=>safeCheckoutUrl(url,"paystack"));
});

test("cancellation during provider verification also triggers a refund",async()=>{
 liveFixture();await payments.createPaystackCheckout("booking");cancelDuringVerification=true;refund.status="processed";
 await payments.confirmPaystackPayment(String(transaction.reference));assert.equal(booking.status,"CANCELLED");assert.equal(booking.paymentStatus,"REFUNDED");
});

test("signed held refund webhook returns review-required with exact verified refund evidence, not settlement",async()=>{
 events.push({provider:"paystack",providerEventId:"settlement_review:paystack:test:"+transaction.reference,type:"settlement.snapshot_review",bookingId:"booking",sessionId:null,paymentIntentId:"123",amountCents:17000,currency:"zar",status:"NEEDS_REVIEW"});
 refund.status="processed";const payload=JSON.stringify({event:"refund.processed",data:{id:456,amount:1}});
 const signature=createHmac("sha512",process.env.PAYSTACK_SECRET_KEY!).update(payload).digest("hex");
 const req=()=>new Request("http://localhost/api/webhooks/paystack",{method:"POST",headers:{"x-paystack-signature":signature},body:payload});
 for(let i=0;i<2;i++){const response=await webhook.POST(req());assert.equal(response.status,200);assert.equal((await response.json()).reviewRequired,true)}
 const observed=events.filter(e=>e.type==="settlement.snapshot_refund_review");assert.equal(observed.length,1);assert.equal(observed[0].amountCents,17000);assert.equal(observed[0].bookingId,"booking");assert.equal(booking.paymentStatus,"UNPAID");assert.equal(ledger.length,0);
});

test("test Paystack charge cannot call refund API, but exact test refund read is isolated",async()=>{
 await payments.createPaystackCheckout("booking");await payments.confirmPaystackPayment(String(transaction.reference));
 assert.equal(booking.paymentStatus,"TEST_PAID");
 await assert.rejects(payments.requestPaystackRefund("booking"),/Test or unverified/);
 assert.equal(calls.filter(c=>c.path.startsWith("/refund")).length,0);
 refund.status="processed";
 assert.equal(await payments.reconcilePaystackRefund(attempt as never,refund as never),true);
 assert.equal(booking.paymentStatus,"TEST_REFUNDED");assert.equal(ledger.length,0);
 assert.ok(events.some(e=>e.type==="refund.test_observation"));
});
