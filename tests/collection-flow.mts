import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true",STRIPE_SECRET_KEY:"sk_test_isolated_no_network"});
delete process.env.NEXT_PUBLIC_SUPABASE_URL; delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const order = {driverId:null, pickupVerified:false, otpVerified:false, otpCode:"123456",otpAttempts:0,paidAt:new Date(),id:"noah_test",userId:"customer",type:"GROCERY",status:"PENDING",vendorId:"merchant",merchantStatus:"PENDING",fulfillment:"collection",dispatchReady:false,paymentStatus:"PAID",total:220,currency:"zar",stripeSessionId:null as string|null,orderLines:[] as unknown[],aiAgentLog:{source:"noah-commerce",vendorId:"merchant",fulfillment:"collection"},user:{email:"customer@test.invalid"},vendor:{approvalStatus:"APPROVED",proposalOnly:false},paymentProvider:null as string|null};
const notices: Array<{userId:string}>=[];
let driverCalls=0;
Object.assign(globalThis,{prisma:{
  user:{findUnique:async({where}:{where:{id:string}})=>({id:where.id,email:where.id+"@test.invalid",name:where.id,phone:"1",role:where.id.includes("vendor")?"VENDOR":"USER"})},
  vendor:{findUnique:async({where}:{where:{id?:string;userId?:string}})=>({id:where.userId==="other-vendor"?"other":"merchant",userId:"vendor",businessName:"Market",services:["GROCERY"],approvalStatus:"APPROVED"})},
  booking:{
    findUnique:async()=>({...order}),
    updateMany:async({where,data}:{where:{vendorId?:string;merchantStatus?:string;status?:string|{notIn:string[]};paymentStatus?:string|{in:string[]};stripeSessionId?:string|null;OR?:Array<{paymentProvider:string|null}>};data:object})=>{
      if(where.OR && !where.OR.some(option => option.paymentProvider===order.paymentProvider)) return {count:0};
      if("stripeSessionId" in where && where.stripeSessionId!==order.stripeSessionId) return {count:0};
      if(typeof where.status==="string" && where.status!==order.status) return {count:0};
      if(typeof where.status==="object" && where.status.notIn.includes(order.status))return {count:0};
      if(where.vendorId && where.vendorId!==order.vendorId)return {count:0};
      if(where.merchantStatus && where.merchantStatus!==order.merchantStatus)return {count:0};
      if(typeof where.paymentStatus==="string" && where.paymentStatus!==order.paymentStatus) return {count:0};
      if(typeof where.paymentStatus==="object" && !where.paymentStatus.in.includes(order.paymentStatus)) return {count:0};
      Object.assign(order,data);return {count:1};
    },
    update:async({data}:{data:object})=>Object.assign(order,data),
  },
  notification:{create:async({data}:{data:{userId:string}})=>{notices.push(data);return data;},upsert:async({create}:{create:{id:string;userId:string}})=>{const existing=notices.find(n=>(n as {id?:string}).id===create.id);if(existing)return existing;notices.push(create);return create;}},
  driver:{findMany:async()=>{driverCalls++;return[];}},
}});
// The audit trail and ledger are written on real lifecycle moves. These suites
// are not asserting them, so they get inert stubs: without them the resilient
// catch in the production code would fill the output with misleading errors.
Object.assign((globalThis as unknown as { prisma: Record<string, unknown> }).prisma, {
  $queryRaw: async () => [],
  inventoryReservation: { findMany: async () => [], updateMany: async () => ({count:0}) },
  substitutionOffer: { findMany: async () => [] },
  partialAdjustment: { findMany: async () => [] },
  bookingEvent: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.bookingEvent ?? { create: async () => null },
  ledgerEntry: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.ledgerEntry ?? { createMany: async () => ({ count: 0 }), findMany: async () => [] },
});
const collectionDb = (globalThis as unknown as { prisma: Record<string, unknown> }).prisma;
collectionDb.$transaction = async (work: (tx: unknown) => Promise<unknown>) => {
  const snapshot = structuredClone(order), priorNotices = notices.length;
  try { return await work(collectionDb); }
  catch (error) { Object.assign(order, snapshot); notices.length = priorNotices; throw error; }
};
const ack=await import("../app/api/vendors/orders/ack/route");
const collected=await import("../app/api/agent/collected/route");
const verifyCollection=await import("../app/api/vendors/orders/collect/route");
const notifications=await import("../lib/notifications");
const payments=await import("../lib/payments");
const {getStripe}=await import("../lib/stripe");
const request=(actor:string,body:object)=>new Request("http://localhost/test",{method:"POST",headers:{"content-type":"application/json","x-nowww-user-id":actor},body:JSON.stringify(body)});
test("unrelated merchants cannot prepare another merchant order",async()=>{
  assert.equal((await ack.POST(request("other-vendor",{bookingId:order.id}))).status,404);assert.equal(order.status,"PENDING");
});
test("unpaid orders cannot be prepared",async()=>{
  order.paymentStatus="UNPAID";
  assert.equal((await ack.POST(request("vendor",{bookingId:order.id}))).status,409);
  order.paymentStatus="PAID";
});
test("merchant prepares, marks ready and verifies collection; owner cannot self-complete",async()=>{
  assert.equal((await collected.POST(request("customer",{bookingId:order.id,confirmed:true}))).status,409);
  assert.equal((await ack.POST(request("vendor",{bookingId:order.id}))).status,200);
  assert.equal(order.status,"IN_PROGRESS");
  assert.equal((await ack.POST(request("vendor",{bookingId:order.id,action:"ready"}))).status,200);
  assert.equal(order.status,"ARRIVED");
  assert.equal((await collected.POST(request("other",{bookingId:order.id,confirmed:true}))).status,404);
  assert.equal((await collected.POST(request("customer",{bookingId:order.id,confirmed:true}))).status,409);
  assert.equal((await verifyCollection.POST(request("customer",{bookingId:order.id,code:"123456"}))).status,403);
  assert.equal((await verifyCollection.POST(request("other-vendor",{bookingId:order.id,code:"123456"}))).status,404);
  assert.equal((await verifyCollection.POST(request("vendor",{bookingId:order.id,code:"123456"}))).status,200);
  assert.equal(order.status,"COMPLETED"); assert.equal(order.otpVerified,true);
  assert.equal((await collected.POST(request("customer",{bookingId:order.id,confirmed:true}))).status,200);
});
test("paid collection notifies only the customer and selected merchant, no drivers",async()=>{
  notices.length=0;
  await notifications.notifyPaymentReceived({bookingId:order.id,userId:"customer",type:"GROCERY",total:220,provider:"stripe",commerce:order.aiAgentLog});
  assert.deepEqual(notices.map(n=>n.userId),["customer","vendor"]);assert.equal(driverCalls,0);
  // The customer's notice opens this order, not the list of every order.
  assert.equal((notices[0] as unknown as {data:{href:string}}).data.href,`/track/${order.id}`);
});
test("checkout uses stored amount and stable idempotency; uncertain prior checkout cannot create another",async()=>{
  order.status="PENDING";order.paymentStatus="UNPAID";
  const stripe=getStripe();
  let calls=0;let params:unknown;let options:unknown;
  stripe.checkout.sessions.create=(async(p:unknown,o:unknown)=>{calls++;params=p;options=o;return {id:"session",url:"https://checkout.stripe.com/test",status:"open"};}) as never;
  await payments.createStripeCheckout(order.id);
  assert.equal((params as {line_items:Array<{price_data:{unit_amount:number}}>}).line_items[0].price_data.unit_amount,22000);
  assert.equal((options as {idempotencyKey:string}).idempotencyKey,"checkout:noah_test:initial");
  stripe.checkout.sessions.retrieve=(async()=>{throw new Error("temporary failure");}) as never;
  await assert.rejects(payments.createStripeCheckout(order.id),/verify the existing/);assert.equal(calls,1);
  stripe.checkout.sessions.retrieve=(async()=>({id:"session",url:"https://checkout.stripe.com/test",status:"open",amount_total:22000,currency:"zar",metadata:{bookingId:order.id,userId:order.userId}})) as never;
  assert.equal((await payments.createStripeCheckout(order.id)).reused,true);assert.equal(calls,1);
});


test("legacy booking retries also stop on uncertainty or completed payment", async () => {
  const originalId = order.id;
  order.id = "legacy-order";
  order.paymentStatus = "FAILED";
  order.stripeSessionId = "session";
  const stripe = getStripe();
  let creates = 0;
  stripe.checkout.sessions.create = (async () => { creates++; throw new Error("Must not create"); }) as never;
  try {
    stripe.checkout.sessions.retrieve = (async () => { throw new Error("timeout"); }) as never;
    await assert.rejects(payments.createStripeCheckout(order.id), /verify the existing/);
    stripe.checkout.sessions.retrieve = (async () => ({ status: "complete", payment_status: "paid" })) as never;
    await assert.rejects(payments.createStripeCheckout(order.id), /Payment is processing/);
    stripe.checkout.sessions.retrieve = (async () => ({ status: "open", url: "https://checkout.stripe.com/test", amount_total: 1, currency: "zar", metadata: { bookingId: order.id, userId: order.userId } })) as never;
    await assert.rejects(payments.createStripeCheckout(order.id), /does not match/);
    assert.equal(creates, 0);
  } finally { order.id = originalId; }
});

test("expired checkout renews idempotently using authoritative cents; invalid totals never reach Stripe", async () => {
  const stripe = getStripe();
  const stored = order as typeof order & { totalCents?: number };
  order.paymentStatus = "FAILED";
  order.stripeSessionId = "expired_session";
  stored.totalCents = 21999;
  let creates = 0;
  stripe.checkout.sessions.retrieve = (async () => ({ status: "expired" })) as never;
  stripe.checkout.sessions.create = (async (params: { line_items: Array<{ price_data: { unit_amount: number; currency: string } }> }, options: { idempotencyKey: string }) => {
    creates++;
    assert.equal(params.line_items[0].price_data.unit_amount, 21999);
    assert.equal(params.line_items[0].price_data.currency, "zar");
    assert.equal(options.idempotencyKey, "checkout:noah_test:expired_session");
    return { id: "replacement", url: "https://checkout.stripe.com/test" };
  }) as never;
  try {
    await payments.createStripeCheckout(order.id);
    await payments.validatePaidSession({ id: "replacement", payment_status: "paid", amount_total: 21999, currency: "zar", metadata: { bookingId: order.id, userId: order.userId, checkoutClaimId: (order.aiAgentLog as unknown as {stripeCheckout:{claimId:string}}).stripeCheckout.claimId } } as never, order.id);
    stored.totalCents = 0;
    await assert.rejects(payments.createStripeCheckout(order.id), /Invalid booking total/);
    stored.totalCents = Number.NaN;
    await assert.rejects(payments.createStripeCheckout(order.id), /Invalid booking total/);
    assert.equal(creates, 1);
  } finally { delete stored.totalCents; }
});

test("malformed checkout input returns a client error before any provider call", async () => {
  const checkout = await import("../app/api/checkout/route");
  for (const body of [null, [], { bookingId: 42 }, { bookingId: "noah_test", provider: {} }, { bookingId: "noah_test", provider: "unknown" }]) {
    const response = await checkout.POST(new Request("http://localhost/api/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    assert.equal(response.status, 400);
  }
});

 test("a merchant suspended after order creation cannot open a Stripe checkout", async () => {
  order.status="PENDING"; order.paymentStatus="UNPAID"; order.stripeSessionId=null;
  order.vendor.approvalStatus="SUSPENDED";
  try { await assert.rejects(payments.createStripeCheckout(order.id), /cannot accept payments/); }
  finally { order.vendor.approvalStatus="APPROVED"; }
 });
 test("a competing provider claim prevents a Stripe session from being opened", async () => {
  order.status="PENDING"; order.paymentStatus="UNPAID"; order.stripeSessionId=null; order.paymentProvider=null;
  const db=(globalThis as unknown as {prisma:{booking:{updateMany:(args:unknown)=>Promise<{count:number}>}}}).prisma;
  const original=db.booking.updateMany;
  let creates=0;
  getStripe().checkout.sessions.create=(async()=>{creates++;throw new Error("must not charge");}) as never;
  db.booking.updateMany=async (args:unknown)=>{order.paymentProvider="paystack";return original(args);};
  try {
    await assert.rejects(payments.createStripeCheckout(order.id), /Order changed/);
    assert.equal(creates,0);
  } finally { db.booking.updateMany=original;order.paymentProvider=null; }
 });
