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
let heartbeats: Row[] = [];
let failLedgerWrites=false;
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key,value]) => {
    if(key === "OR") return (value as Row[]).some((x)=>matches(row,x));
    if(value && typeof value === "object" && !Array.isArray(value)) {
      const op = value as Row;
      if(op.in) return (op.in as unknown[]).includes(row[key]);
      if(op.notIn) return !(op.notIn as unknown[]).includes(row[key]);
      if("not" in op) return row[key] !== op.not;
    }
    return row[key] === value;
  });
}
const db: Row = {
 opsHeartbeat: { upsert: async({where,create,update}:Args)=>{const old=heartbeats.find(e=>e.name===where.name);if(old)Object.assign(old,update);else heartbeats.push(create);return old||create;} },
 booking: {
  findUnique: async()=>({...structuredClone(booking),paystackAttempt:structuredClone(attempt)}),
  updateMany: async({where,data}:Args)=>{if(!matches(booking,where))return {count:0};Object.assign(booking,data);return {count:1};},
 },
 paystackAttempt: {
  findUnique:async({where,include}:Args)=>attempt && matches(attempt,where) ? {...structuredClone(attempt),...(include?.booking?{booking:structuredClone(booking)}:{})} : null,
  create:async({data}:Args)=>{if(attempt)throw Object.assign(Error(),{code:"P2002"});attempt={id:"attempt",createdAt:new Date(),refundStatus:null,refundId:null,transactionId:null,checkoutUrl:null,status:"INITIALIZING",...data};return structuredClone(attempt);},
  update:async({data}:Args)=>{Object.assign(attempt!,data);return structuredClone(attempt);},
  updateMany:async({where,data}:Args)=>{if(!attempt||!matches(attempt,where))return {count:0};Object.assign(attempt,data);return {count:1};},
 },
 paymentEvent:{findUnique:async({where}:Args)=>events.find(e=>e.providerEventId===where.providerEventId)||null,updateMany:async({where,data}:Args)=>{const found=events.filter(e=>matches(e,where));found.forEach(e=>Object.assign(e,data));return {count:found.length};},upsert:async({where,create,update}:Args)=>{const old=events.find(e=>e.providerEventId===where.providerEventId);if(old)Object.assign(old,update);else events.push(create);return old||create;}},
 bookingEvent:{create:async()=>({})},
 ledgerEntry:{findMany:async({where}:Args)=>structuredClone(ledger.filter(e=>!(where?.reference as {not?:{endsWith?:string}})?.not?.endsWith || !String(e.reference).endsWith((where.reference as {not:{endsWith:string}}).not.endsWith))),createMany:async({data}:Args)=>{if(failLedgerWrites)throw new Error("synthetic ledger outage");const rows=(data as unknown as Row[]).filter(e=>!ledger.some(old=>old.reference===e.reference));ledger.push(...rows);return {count:rows.length};}},
 user:{findUnique:async()=>({id:"customer",email:"buyer@example.invalid",name:"Buyer",phone:"+27821111111",role:"USER"})},
 vendor:{findUnique:async()=>null},
 notification:{create:async()=>({id:"notice"})},
 pushDevice:{findMany:async()=>[]},
 driver:{findMany:async()=>[]},
};
db.$queryRaw=async()=>[{paymentStatus:booking.paymentStatus}];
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
 booking={id:"booking",userId:"customer",type:"GROCERY",status:"PENDING",paymentStatus:"UNPAID",paymentProvider:null,stripeSessionId:null,stripePaymentIntentId:null,total:170,totalCents:17000,currency:"zar",vendor:null,vendorId:null,user:{email:"buyer@example.invalid"},orderLines:[],aiAgentLog:{},dispatchReady:false};
 attempt=null;calls=[];events=[];ledger=[];heartbeats=[];failLedgerWrites=false;verifyFailure=false;refundTimeout=false;cancelDuringVerification=false;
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
test("checkout reuse withholds the link when cancellation happens during provider verification", async () => {
 await payments.createPaystackCheckout("booking");
 transaction.status = "pending"; cancelDuringVerification = true;
 await assert.rejects(payments.createPaystackCheckout("booking"), /Order changed/);
 assert.equal(booking.status, "CANCELLED");
 assert.equal(calls.filter(c => c.path === "/transaction/initialize").length, 1);
});
test("initial checkout withholds the link after cancellation or an amount change during initialization", async () => {
 const originalFetch = globalThis.fetch;
 const persistedAttempts = db.paystackAttempt as { findUnique: (args: { where: Row }) => Promise<Row | null> };
 try {
  for (const change of [() => { booking.status = "CANCELLED"; }, () => { booking.creditAppliedCents = 100; }]) {
   booking.status = "PENDING"; booking.paymentStatus = "UNPAID"; booking.creditAppliedCents = 0; attempt = null;
   globalThis.fetch = async (input, init) => {
    const response = await originalFetch(input, init);
    if (String(input).includes("/transaction/initialize")) change();
    return response;
   };
   await assert.rejects(payments.createPaystackCheckout("booking"), /Order changed/);
   const persisted = await persistedAttempts.findUnique({ where: { bookingId: "booking" } });
   assert.equal(persisted?.checkoutUrl, "https://checkout.paystack.com/isolated");
  }
 } finally { globalThis.fetch = originalFetch; }
});
test("delivery initiation and reuse reject an unverified or moved merchant pin without provider calls", async () => {
 const vendorModel = db.vendor as { findUnique: () => Promise<unknown> };
 const userModel = db.user as { findUnique: () => Promise<unknown> };
 const previousVendor = vendorModel.findUnique, previousUser = userModel.findUnique;
 const pickup = { address: "Synthetic reviewed shop door", lat: -30.2, lng: 30.8 };
 let verified = false; let address = { ...pickup };
 vendorModel.findUnique = async () => ({ userId: "merchant", pickupVerified: verified, proposalOnly: false, approvalStatus: "APPROVED" });
 userModel.findUnique = async () => ({ address });
 booking.vendorId = "merchant"; booking.vendor = { approvalStatus: "APPROVED", proposalOnly: false };
 booking.fulfillment = "delivery"; booking.pickup = pickup;
 try {
  await assert.rejects(payments.createPaystackCheckout("booking"), /needs verification/); assert.equal(calls.length, 0);
  verified = true;
  assert.equal((await payments.createPaystackCheckout("booking")).reused, false);
  transaction.status = "pending";
  const requests = calls.length;
  verified = false;
  await assert.rejects(payments.createPaystackCheckout("booking"), /needs verification/); assert.equal(calls.length, requests);
  verified = true; address = { ...pickup, lat: -30.21 };
  await assert.rejects(payments.createPaystackCheckout("booking"), /changed/); assert.equal(calls.length, requests);
  booking.fulfillment = "collection";
  assert.equal((await payments.createPaystackCheckout("booking")).reused, true);
 } finally { vendorModel.findUnique = previousVendor; userModel.findUnique = previousUser; }
});
test("a pin move during Paystack initialization keeps durable reconciliation but withholds the link", async () => {
 const vendorModel = db.vendor as { findUnique: () => Promise<unknown> };
 const userModel = db.user as { findUnique: () => Promise<unknown> };
 const previousVendor = vendorModel.findUnique, previousUser = userModel.findUnique, previousFetch = globalThis.fetch;
 const pickup = { address: "Synthetic reviewed shop door", lat: -30.2, lng: 30.8 }; let verified = true;
 vendorModel.findUnique = async () => ({ userId: "merchant", pickupVerified: verified, proposalOnly: false, approvalStatus: "APPROVED" });
 userModel.findUnique = async () => ({ address: pickup });
 booking.vendorId = "merchant"; booking.vendor = { approvalStatus: "APPROVED", proposalOnly: false }; booking.fulfillment = "delivery"; booking.pickup = pickup;
 globalThis.fetch = async (input, init) => { const result = await previousFetch(input, init); if (String(input).includes("/transaction/initialize")) verified = false; return result; };
 try {
  await assert.rejects(payments.createPaystackCheckout("booking"), /needs verification/);
  assert.equal(calls.filter(c => c.path === "/transaction/initialize").length, 1);
  assert.equal(attempt?.checkoutUrl, "https://checkout.paystack.com/isolated");
  assert.equal(booking.paymentStatus, "PENDING");
 } finally { vendorModel.findUnique = previousVendor; userModel.findUnique = previousUser; globalThis.fetch = previousFetch; }
});
test("only verified matching payments settle, and replay does not repost the ledger",async()=>{
 await payments.createPaystackCheckout("booking");
 await payments.confirmPaystackPayment(String(transaction.reference));assert.equal(booking.paymentStatus,"PAID");
 const count=ledger.length;await payments.confirmPaystackPayment(String(transaction.reference));assert.equal(ledger.length,count);
 assert.equal(events.filter(e=>e.type==="charge.success").length,1);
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
 assert.equal((await webhook.POST(req(signature))).status,200);assert.equal(booking.paymentStatus,"PAID");
});
test("pending refunds never appear completed and concurrent requests do not duplicate the refund",async()=>{
 await payments.createPaystackCheckout("booking");await payments.confirmPaystackPayment(String(transaction.reference));
 await Promise.all([payments.requestPaystackRefund("booking"),payments.requestPaystackRefund("booking")]);
 assert.equal(calls.filter(c=>c.path==="/refund").length,1);assert.equal(booking.paymentStatus,"PAID");
 refund.status="processed";assert.equal(await payments.requestPaystackRefund("booking"),true);assert.equal(booking.paymentStatus,"REFUNDED");
 assert.equal(events.filter(e=>e.type==="refund.processed").length,1);
});
test("uncertain refund responses are reconciled instead of submitted again",async()=>{
 await payments.createPaystackCheckout("booking");await payments.confirmPaystackPayment(String(transaction.reference));
 refundTimeout=true;await assert.rejects(payments.requestPaystackRefund("booking"));
 refundTimeout=false;refund.status="processed";assert.equal(await payments.requestPaystackRefund("booking"),true);
 assert.equal(calls.filter(c=>c.path==="/refund").length,1);
});
test("payment after cancellation is refunded without reopening fulfillment",async()=>{
 await payments.createPaystackCheckout("booking");booking.status="CANCELLED";refund.status="processed";
 await payments.confirmPaystackPayment(String(transaction.reference));assert.equal(booking.status,"CANCELLED");assert.equal(booking.dispatchReady,false);assert.equal(booking.paymentStatus,"REFUNDED");
});
test("partial or unrelated refunds are flagged and cannot mark the booking refunded",async()=>{
 await payments.createPaystackCheckout("booking");await payments.confirmPaystackPayment(String(transaction.reference));
 refund.amount=1;await assert.rejects(payments.reconcilePaystackRefund(attempt as never,refund as never));assert.equal(booking.paymentStatus,"PAID");
 assert.ok(events.some(e=>e.type==="refund.mismatch"&&e.status==="NEEDS_REVIEW"));
});
test("checkout navigation accepts only the matching provider's secure domain",()=>{
 assert.equal(safeCheckoutUrl("https://checkout.paystack.com/abc","paystack"),"https://checkout.paystack.com/abc");
 for(const url of ["http://checkout.paystack.com/abc","https://checkout.paystack.com.evil.invalid/a","https://checkout.stripe.com/a","https://user@checkout.paystack.com/a"])assert.throws(()=>safeCheckoutUrl(url,"paystack"));
});

test("cancellation during provider verification also triggers a refund",async()=>{
 await payments.createPaystackCheckout("booking");cancelDuringVerification=true;refund.status="processed";
 await payments.confirmPaystackPayment(String(transaction.reference));assert.equal(booking.status,"CANCELLED");assert.equal(booking.paymentStatus,"REFUNDED");
});


test("refunded confirmation and its replay never say paid; an unbacked flag is refused",async()=>{
 await payments.createPaystackCheckout("booking");await payments.confirmPaystackPayment(transaction.reference);
 refund.status="processed";await payments.requestPaystackRefund("booking");transaction.status="reversed";
 assert.equal((await payments.confirmPaystackPayment(transaction.reference)).paymentStatus,"refunded");
 const before=calls.length;assert.equal((await payments.confirmPaystackPayment(transaction.reference)).paymentStatus,"refunded");
 assert.equal(calls.length,before,"persisted provider proof is enough; do not initiate a payment");
 events=[];await assert.rejects(payments.confirmPaystackPayment(transaction.reference),/requires provider reconciliation/);
});

test("a stale pending refund observation cannot downgrade processed proof",async()=>{
 await payments.createPaystackCheckout("booking");await payments.confirmPaystackPayment(transaction.reference);
 refund.status="processed";await payments.requestPaystackRefund("booking");
 const settled=structuredClone(attempt!);refund.status="pending";
 assert.equal(await payments.reconcilePaystackRefund(settled as never,refund as never),false);
 assert.equal(attempt!.refundStatus,"processed");
 assert.equal(events.find(e=>e.providerEventId===`paystack:refund:${refund.id}`)?.status,"PROCESSED");
 assert.equal((await payments.confirmPaystackPayment(transaction.reference)).paymentStatus,"refunded");
});

test("payment proof heartbeat is mode-scoped and excludes unknown, pending and mismatched signed events",async()=>{
 const deliver=async(event:Row)=>{const body=JSON.stringify(event);return webhook.POST(new Request("http://localhost/api/webhooks/paystack",{
 method:"POST",headers:{"x-paystack-signature":createHmac("sha512",process.env.PAYSTACK_SECRET_KEY!).update(body).digest("hex")},body}));};
 await deliver({event:"unknown.event",data:{}});
 assert.ok(heartbeats.some(h=>h.name==="webhook:paystack"));
 assert.equal(heartbeats.some(h=>h.name==="webhook:paystack:test"),false);
 await payments.createPaystackCheckout("booking");transaction.status="pending";
 await deliver({event:"charge.success",data:{reference:transaction.reference}});
 assert.equal(heartbeats.some(h=>h.name==="webhook:paystack:test"),false);
 transaction.status="success";transaction.amount=1;
 await deliver({event:"charge.success",data:{reference:transaction.reference}});
 assert.equal(heartbeats.some(h=>h.name==="webhook:paystack:test"),false);
 events=[];transaction.amount=17000;await deliver({event:"charge.success",data:{reference:transaction.reference}});
 assert.ok(heartbeats.some(h=>h.name==="webhook:paystack:test"));
 assert.equal(heartbeats.some(h=>h.name==="webhook:paystack:live"),false);
});


test("payment fact survives a ledger outage; a verified replay repairs it before proof is acknowledged",async()=>{
 await payments.createPaystackCheckout("booking");failLedgerWrites=true;
 await assert.rejects(payments.confirmPaystackPayment(transaction.reference),/synthetic ledger outage/);
 assert.equal(booking.paymentStatus,"PAID","real provider fact survives accounting failure");
 assert.equal(ledger.length,0);assert.equal(events.some(e=>e.type==="charge.success"&&e.status==="PROCESSED"),false);
 failLedgerWrites=false;
 assert.equal((await payments.confirmPaystackPayment(transaction.reference)).paymentStatus,"paid");
 assert.equal(ledger.filter(e=>e.entryType==="CHARGE").length,1);
 assert.equal(events.filter(e=>e.type==="charge.success"&&e.status==="PROCESSED").length,1);
 const count=ledger.length;await payments.confirmPaystackPayment(transaction.reference);assert.equal(ledger.length,count);
});

