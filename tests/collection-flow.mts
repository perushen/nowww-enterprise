import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true",STRIPE_SECRET_KEY:"sk_test_isolated_no_network"});
delete process.env.NEXT_PUBLIC_SUPABASE_URL; delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const order = {id:"noah_test",userId:"customer",type:"GROCERY",status:"PENDING",vendorId:"merchant",merchantStatus:"PENDING",fulfillment:"collection",dispatchReady:false,paymentStatus:"PAID",total:220,currency:"zar",stripeSessionId:null as string|null,orderLines:[] as unknown[],aiAgentLog:{source:"noah-commerce",vendorId:"merchant",fulfillment:"collection"},user:{email:"customer@test.invalid"}};
const notices: Array<{userId:string}>=[];
let driverCalls=0;
Object.assign(globalThis,{prisma:{
  user:{findUnique:async({where}:{where:{id:string}})=>({id:where.id,email:where.id+"@test.invalid",name:where.id,phone:"1",role:where.id.includes("vendor")?"VENDOR":"USER"})},
  vendor:{findUnique:async({where}:{where:{id?:string;userId?:string}})=>({id:where.userId==="other-vendor"?"other":"merchant",userId:"vendor",businessName:"Market",services:["GROCERY"],approvalStatus:"APPROVED"})},
  booking:{
    findUnique:async()=>({...order}),
    updateMany:async({where,data}:{where:{vendorId?:string;merchantStatus?:string;status?:string|{notIn:string[]};paymentStatus?:string|{in:string[]}};data:object})=>{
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
test("merchant prepares and marks ready; only owner confirms collection",async()=>{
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
  stripe.checkout.sessions.retrieve=(async()=>({id:"session",url:"https://checkout.stripe.com/test",status:"open"})) as never;
  assert.equal((await payments.createStripeCheckout(order.id)).reused,true);assert.equal(calls,1);
});

