import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";
import { GET } from "../app/api/bookings/[id]/route";
import { runRecoverySweep } from "../lib/recovery";
import { NO_ACCEPTANCE_REASON } from "../lib/ride/request-progress";

if (!/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/ride_recovery_fixture$/.test(process.env.DATABASE_URL ?? "")) {
  throw new Error("This proof explicitly requires a disposable loopback-only ride_recovery_fixture database.");
}
assert.equal(process.env.ENTERPRISE_DEMO,"true");
assert.equal(process.env.NODE_ENV,"test");
assert.ok(!process.env.VERCEL_ENV);
const buyer = await prisma.user.create({data:{email:"ride-buyer@fixture.invalid",phone:"+27000000001",name:"Synthetic Buyer"}});
const second = await prisma.user.create({data:{email:"ride-other@fixture.invalid",phone:"+27000000002",name:"Synthetic Stranger"}});
const staff = await prisma.user.create({data:{email:"ride-staff@fixture.invalid",phone:"+27000000003",name:"Synthetic Staff",role:"ADMIN"}});
async function trip(props: Record<string, unknown> = {}) {
  return prisma.booking.create({ data: {userId:buyer.id,type:"RIDE",total:55.5,totalCents:5550,
    fulfillment:"delivery",aiAgentLog:{testMode:true}, ...props } });
}
async function load(id: string, userId = buyer.id) {
  const res = await GET(new Request("http://127.0.0.1/api/bookings/"+id,{headers:{"X-Nowww-User-Id":userId}}),{params:Promise.resolve({id})});
  return [res.status, await res.json()] as const;
}
try {
  const pending = await trip();
  assert.equal((await load(pending.id))[1].booking.rideRequestPhase,"payment");
  await prisma.booking.update({where:{id:pending.id},data:{paymentStatus:"PENDING"}});
  assert.equal((await load(pending.id))[1].booking.rideRequestPhase,"checking_payment");
  await prisma.booking.update({where:{id:pending.id},data:{paymentStatus:"PAID"}});
  assert.equal((await load(pending.id))[1].booking.rideRequestPhase,"queued");
  await prisma.booking.update({where:{id:pending.id},data:{dispatchReady:true,dispatchOpenedAt:new Date()}});
  assert.equal((await load(pending.id))[1].booking.rideRequestPhase,"searching");
  assert.equal((await load(pending.id,second.id))[0],404);
  assert.equal((await load(pending.id,staff.id))[1].booking.rideRequestPhase,undefined);
  console.log("PASS real GET handler and migrated DB: pending payment, queued, active search, owner-only search state");
  const releaseOff = await trip({paymentStatus:"PAID",dispatchReady:true,dispatchOpenedAt:new Date(),aiAgentLog:{testMode:false}});
  assert.equal((await load(releaseOff.id))[1].booking.rideRequestPhase,"paused");
  const ordinary = await trip({status:"CANCELLED",paymentStatus:"UNPAID"});
  assert.equal((await load(ordinary.id))[1].booking.rideRequestPhase,undefined);
  console.log("PASS release-off and ordinary cancellation are not no-match");
  const expired = await trip({paymentStatus:"PAID",dispatchReady:true,dispatchOpenedAt:new Date(Date.now()-3_600_000),dispatchWave:1});
  assert.equal((await load(expired.id))[1].booking.rideRequestPhase,"searching");
  await Promise.all([runRecoverySweep(),runRecoverySweep()]);
  const after = (await load(expired.id))[1].booking;
  assert.equal(after.rideRequestPhase,"no_match");
  assert.equal(after.status,"CANCELLED");
  assert.equal(after.paymentStatus,"PAID");
  assert.equal(await prisma.bookingEvent.count({where:{bookingId:expired.id,event:"CANCELLED",
    metadata:{path:["reason"],equals:NO_ACCEPTANCE_REASON}}}),1);
  assert.equal(await prisma.bookingEvent.count({where:{bookingId:expired.id,event:"REFUND_SUCCEEDED"}}),0);
  console.log("PASS concurrent recovery records one authoritative timeout and never reports an unverified refund");
} finally { await prisma.$disconnect(); }
