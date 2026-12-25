import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true",STRIPE_SECRET_KEY:"sk_test_isolated_no_network"});
delete process.env.NEXT_PUBLIC_SUPABASE_URL; delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const order = {id:"noah_test",userId:"customer",type:"GROCERY",status:"PENDING",vendorId:"merchant",merchantStatus:"PENDING",fulfillment:"collection",driverId:null,dispatchReady:false,paymentStatus:"PAID",total:220,totalCents:22000,creditAppliedCents:0,currency:"zar",stripeSessionId:null as string|null,orderLines:[{id:"noah_test:line:0",bookingId:"noah_test",productId:"p",vendorId:"merchant",nameSnapshot:"Synthetic basket",categorySnapshot:"GROCERY",unitCents:22000,quantity:1,lineTotalCents:22000}],aiAgentLog:{source:"noah-commerce",quoteId:"test",vendorId:"merchant",fulfillment:"collection",transportCents:0,totalCents:22000,testMode:true,items:[{productId:"p",name:"Synthetic basket",unitCents:22000,quantity:1}]},user:{email:"customer@test.invalid"},vendor:{approvalStatus:"APPROVED",proposalOnly:false},paymentProvider:null as string|null};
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
  orderLine:{findMany:async()=>structuredClone(order.orderLines)},
  paymentEvent:{findFirst:async()=>null,findMany:async()=>[]},
  notification:{create:async({data}:{data:{userId:string}})=>{notices.push(data);return data;}},
  driver:{findMany:async()=>{driverCalls++;return[];}},
}});
// The audit trail and ledger are written on real lifecycle moves. These suites
// are not asserting them, so they get inert stubs: without them the resilient
// catch in the production code would fill the output with misleading errors.
Object.assign((globalThis as unknown as { prisma: Record<string, unknown> }).prisma, {
  bookingEvent: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.bookingEvent ?? { create: async () => null },
  ledgerEntry: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.ledgerEntry ?? { createMany: async () => ({ count: 0 }), findMany: async () => [] },
});
const ack=await import("../app/api/vendors/orders/ack/route");
const collected=await import("../app/api/agent/collected/route");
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
test("test receipts and historical test-marked PAID cannot prepare or complete collection",async()=>{
  for(const state of ["TEST_PAID","PAID"]){
    order.paymentStatus=state;order.aiAgentLog.testMode=true;order.status="PENDING";order.merchantStatus="PENDING";
    assert.equal((await ack.POST(request("vendor",{bookingId:order.id}))).status,409);
    order.status="ARRIVED";order.merchantStatus="READY";
    assert.equal((await collected.POST(request("customer",{bookingId:order.id,confirmed:true}))).status,409);
  }
  order.status="PENDING";order.merchantStatus="PENDING";order.paymentStatus="PAID";
});
test("merchant prepares and marks ready; only owner confirms collection",async()=>{
  order.aiAgentLog.testMode=false; // Synthetic live-paid record for operational lifecycle, no provider call.
  assert.equal((await collected.POST(request("customer",{bookingId:order.id,confirmed:true}))).status,409);
  assert.equal((await ack.POST(request("vendor",{bookingId:order.id}))).status,200);
  assert.equal(order.status,"IN_PROGRESS");
  assert.equal((await ack.POST(request("vendor",{bookingId:order.id,action:"ready"}))).status,200);
  assert.equal(order.status,"ARRIVED");
  assert.equal((await collected.POST(request("other",{bookingId:order.id,confirmed:true}))).status,404);
  assert.equal((await collected.POST(request("customer",{bookingId:order.id,confirmed:true}))).status,200);
  assert.equal(order.status,"COMPLETED");
});
test("paid collection notifies only the customer and selected merchant, no drivers",async()=>{
  notices.length=0;
  await notifications.notifyPaymentReceived({bookingId:order.id,userId:"customer",type:"GROCERY",total:220,provider:"stripe",commerce:order.aiAgentLog});
  assert.deepEqual(notices.map(n=>n.userId),["customer","vendor"]);assert.equal(driverCalls,0);
  // The customer's notice opens this order, not the list of every order.
  assert.equal((notices[0] as unknown as {data:{href:string}}).data.href,`/track/${order.id}`);
});
test("checkout uses stored amount and stable idempotency; uncertain prior checkout cannot create another",async()=>{
  order.status="PENDING";order.paymentStatus="UNPAID";order.aiAgentLog.testMode=true;
  const stripe=getStripe();
  let calls=0;let params:unknown;let options:unknown;
  stripe.checkout.sessions.create=(async(p:unknown,o:unknown)=>{calls++;params=p;options=o;return {id:"session",url:"https://checkout.stripe.com/test",status:"open",livemode:false};}) as never;
  await payments.createStripeCheckout(order.id);
  assert.equal((params as {line_items:Array<{price_data:{unit_amount:number}}>}).line_items[0].price_data.unit_amount,22000);
  assert.equal((options as {idempotencyKey:string}).idempotencyKey,"checkout:noah_test:initial");
  stripe.checkout.sessions.retrieve=(async()=>{throw new Error("temporary failure");}) as never;
  await assert.rejects(payments.createStripeCheckout(order.id),/verify the existing/);assert.equal(calls,1);
  stripe.checkout.sessions.retrieve=(async()=>({id:"session",url:"https://checkout.stripe.com/test",status:"open",livemode:false,amount_total:22000,currency:"zar",metadata:{bookingId:order.id,userId:order.userId}})) as never;
  assert.equal((await payments.createStripeCheckout(order.id)).reused,true);assert.equal(calls,1);
});


test("legacy booking retries also stop on uncertainty or completed payment", async () => {
  const originalId = order.id;
  const originalLog=order.aiAgentLog;
  order.id = "legacy-order";
  order.aiAgentLog={...originalLog,source:"legacy"};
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
  } finally { order.id = originalId; order.aiAgentLog=originalLog; }
});

test("expired checkout renews idempotently using authoritative cents; invalid totals never reach Stripe", async () => {
  const stripe = getStripe();
  const stored = order as typeof order & { totalCents?: number };
  order.paymentStatus = "FAILED";
  order.stripeSessionId = "expired_session";
  stored.totalCents = 21999;order.total=219.99;order.aiAgentLog.totalCents=21999;order.aiAgentLog.items[0].unitCents=21999;order.orderLines[0].unitCents=21999;order.orderLines[0].lineTotalCents=21999;
  let creates = 0;
  stripe.checkout.sessions.retrieve = (async () => ({ id:"expired_session",status: "expired",livemode:false })) as never;
  stripe.checkout.sessions.create = (async (params: { line_items: Array<{ price_data: { unit_amount: number; currency: string } }> }, options: { idempotencyKey: string }) => {
    creates++;
    assert.equal(params.line_items[0].price_data.unit_amount, 21999);
    assert.equal(params.line_items[0].price_data.currency, "zar");
    assert.equal(options.idempotencyKey, "checkout:noah_test:expired_session");
    return { id: "replacement", url: "https://checkout.stripe.com/test",livemode:false };
  }) as never;
  try {
    await payments.createStripeCheckout(order.id);
    await payments.validatePaidSession({ id: "replacement", livemode:false,payment_status: "paid", amount_total: 21999, currency: "zar", metadata: { bookingId: order.id, userId: order.userId } } as never, order.id);
    stored.totalCents = 0;
    await assert.rejects(payments.createStripeCheckout(order.id), /Order changed|Invalid booking total/);
    stored.totalCents = Number.NaN;
    await assert.rejects(payments.createStripeCheckout(order.id), /Order changed|Invalid booking total/);
    assert.equal(creates, 1);
  } finally { stored.totalCents=22000;order.total=220;order.aiAgentLog.totalCents=22000;order.aiAgentLog.items[0].unitCents=22000;order.orderLines[0].unitCents=22000;order.orderLines[0].lineTotalCents=22000; }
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
