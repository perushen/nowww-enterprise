import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { ownedPaymentProvider, PaymentRoutingError } from "../lib/payment-provider-routing";
import { x402CheckoutState } from "../lib/x402-only-routing";

Object.assign(process.env, {
  NODE_ENV: "test", ENTERPRISE_DEMO: "true",
  PAYMENT_PROVIDER: "paystack", PAYSTACK_SECRET_KEY: "sk_test_isolated",
  STRIPE_SECRET_KEY: "sk_test_isolated", NEXT_PUBLIC_APP_URL: "http://localhost:3000",
});
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "VERCEL_ENV"]) delete process.env[name];
type Row = Record<string, unknown>;
let booking: Row;
let created = 0;
const customer = { id:"customer", email:"c@invalid.example", name:"Test", role:"USER", phone:"ci-test" };
Object.assign(globalThis, {
  prisma: {
    booking: {findUnique: async()=>structuredClone(booking)},
    vendor: {findUnique: async()=>null},
    user: {findUnique: async()=>customer},
    $queryRaw: async()=>[{count:1,windowEnd:new Date(Date.now()+60_000)}],
  },
  stripe: {checkout:{sessions:{create:async()=>{created++;throw new Error("legacy PSP must never run");}}}},
});
globalThis.fetch = async()=>{created++; throw new Error("External provider request prohibited");};
const checkout = await import("../app/api/checkout/route");
const whatsapp = await import("../lib/messaging/whatsapp-payment");
const { createPaystackCheckout } = await import("../lib/paystack-payments");
const post=(provider:string)=>new Request("http://localhost:3000/api/checkout",{
  method:"POST",headers:{"content-type":"application/json","x-nowww-user-id":"customer"},
  body:JSON.stringify({bookingId:"booking",provider}),
});
const get=(actor?:string)=>new Request("http://localhost:3000/api/checkout?bookingId=booking",{headers:actor?{"x-nowww-user-id":actor}:{}});
beforeEach(()=>{
  created=0;
  for(const k of ["NOWWW_X402_ENABLED","NOWWW_X402_PAY_TO","NOWWW_X402_ENVIRONMENT","NOWWW_X402_RATE_ATOMIC_NUMERATOR","NOWWW_X402_RATE_ZAR_MINOR_DENOMINATOR","NOWWW_X402_RATE_SOURCE","NOWWW_X402_RATE_OBSERVED_AT","NOWWW_X402_RATE_EXPIRES_AT"])delete process.env[k];
  booking={id:"booking",userId:"customer",status:"PENDING",paymentStatus:"UNPAID",paymentProvider:null,
    stripeSessionId:null,stripePaymentIntentId:null,paystackAttempt:null,currency:"zar",totalCents:10000,
    aiAgentLog:{testMode:true},vendorId:null};
});
test("payment list has no Paystack/Stripe availability despite installed legacy keys",async()=>{
  const response=await checkout.GET(new Request("http://localhost:3000/api/checkout"));
  const body=await response.json();
  assert.equal(response.status,200);
  assert.equal(body.provider,"x402");
  assert.deepEqual(body.available,[]);
  assert.match(body.notice,/card.*Apple Pay.*Google Pay/);
  assert.equal(response.headers.get("cache-control"),"private, no-store");
});
test("all legacy new-checkout requests are rejected before invoking providers",async()=>{
  for(const provider of ["paystack","stripe","demo"]){
    const response=await checkout.POST(post(provider));
    assert.equal(response.status,400,provider);
    assert.deepEqual((await response.json()).available,[]);
  }
  assert.equal(created,0);
});
test("old Paystack constructor cannot initialize a new payment",async()=>{
  await assert.rejects(createPaystackCheckout("booking"),/retired/i);
  assert.equal(created,0);
});
test("existing Paystack/Stripe claims remain immutable across x402 cutover",async()=>{
  for (const provider of ["paystack","stripe"] as const) {
    booking.paymentProvider=provider;
    const res=await checkout.GET(get("customer"));
    assert.equal(res.status,200);
    const body=await res.json();
    assert.deepEqual(body.available,[]);
    assert.equal(body.provider,provider);
    assert.equal(body.providerLocked,true);
    assert.equal(body.mode,"legacy");
    assert.equal((await checkout.POST(post("auto"))).status,409);
    await assert.rejects(whatsapp.whatsappPaymentLink("customer","booking"),/historical payment/i);
  }
  assert.equal(created,0);
});
test("historical provider contradictions fail closed without opening a new charge",async()=>{
  booking.paymentProvider="paystack";booking.stripeSessionId="cs_old";
  assert.throws(()=>ownedPaymentProvider(booking),PaymentRoutingError);
  assert.equal((await checkout.GET(get("customer"))).status,409);
  assert.equal((await checkout.POST(post("auto"))).status,409);
  assert.equal(created,0);
});
test("booking checkout respects authentication and owner scoping",async()=>{
  assert.equal((await checkout.GET(get())).status,401);
  assert.equal((await checkout.GET(get("other"))).status,404);
});
test("testnet route activates only for reviewed, opted-in test configuration",async()=>{
  Object.assign(process.env,{
    NOWWW_X402_ENVIRONMENT:"test",NOWWW_X402_ENABLED:"true",
    NOWWW_X402_PAY_TO:"0x1111111111111111111111111111111111111111",
    NOWWW_X402_RATE_ATOMIC_NUMERATOR:"1",
    NOWWW_X402_RATE_ZAR_MINOR_DENOMINATOR:"1",
    NOWWW_X402_RATE_SOURCE:"controlled test fixture",
    NOWWW_X402_RATE_OBSERVED_AT:new Date(Date.now()-60_000).toISOString(),
    NOWWW_X402_RATE_EXPIRES_AT:new Date(Date.now()+120_000).toISOString(),
  });
  const res=await checkout.POST(post("auto"));
  assert.equal(res.status,200);
  const body=await res.json();
  assert.equal(body.provider,"x402");
  assert.equal(body.testMode,true);
  assert.match(body.url,/^http:\/\/localhost:3000\/checkout\/x402\?bookingId=booking$/);
  assert.equal(created,0);
});
test("mainnet remains disabled on real orders",async()=>{
  booking.aiAgentLog={testMode:false};
  const res=await checkout.POST(post("x402-mainnet"));
  assert.equal(res.status,503);
  assert.equal(created,0);
  assert.deepEqual(x402CheckoutState(booking,{testnet:true,mainnet:false}).available,[]);
});
