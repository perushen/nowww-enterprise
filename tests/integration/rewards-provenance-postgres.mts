import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after,test } from "node:test";
import { syntheticLivePayment } from "../support/verified-live-payment";

const url=new URL(process.env.DATABASE_URL??"postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST,"1");
assert.ok(["localhost","127.0.0.1","[::1]"].includes(url.hostname));
assert.equal(url.pathname,"/nowww_ci","Dedicated disposable database only");
Object.assign(process.env,{NOWWW_REWARDS_ENABLED:"true",NOWWW_REWARD_CASHBACK_RATE:"0.05",
  NOWWW_REWARD_WELCOME_CENTS:"1000",NOWWW_REWARD_MISSION_CENTS:"500",
  NOWWW_REWARD_REFERRER_CENTS:"2500",NOWWW_REWARD_REFEREE_CENTS:"2500",
  NOWWW_REFERRAL_HOLD_DAYS:"7",NOWWW_REFERRALS_PER_WINDOW:"100"});
const {prisma}=await import("../../lib/prisma");
const {earnOnCompletion,rewardProgress}=await import("../../lib/rewards/earn");
const {claimReferral,referralCodeFor,qualifyReferral,releaseMaturedReferrals,decideHeldReferral}=await import("../../lib/rewards/referrals");
const {VERIFIED_FULL_LIVE_REFUND}=await import("../../lib/rewards/payment-qualification");
const userIds:string[]=[];
const now=new Date(),future=new Date(now.getTime()+8*86_400_000);
async function person(){
  const id=randomUUID();
  await prisma.user.create({data:{id,name:"Synthetic rewards member",email:`${id}@example.invalid`,phone:`ci-${id}`}});
  userIds.push(id);return id;
}
async function order(userId:string,mode:"live"|"unknown"|"sandbox"="live",type:"GROCERY"|"RIDE"="GROCERY"){
  const id=randomUUID(),p=syntheticLivePayment(id,20000);
  await prisma.booking.create({data:{id,userId,type,status:"COMPLETED",paymentStatus:"PAID",total:p.total,totalCents:p.totalCents,
    currency:"zar",creditAppliedCents:0,paymentProvider:mode==="sandbox"?"demo":mode==="live"?"stripe":null,
    ...(mode==="live"?{stripeSessionId:p.stripeSessionId,stripePaymentIntentId:p.stripePaymentIntentId,aiAgentLog:p.aiAgentLog}:{}),
    fulfillment:type==="RIDE"?"delivery":"collection"}});
  if(mode==="live"){
    const e=p.paymentEvents[0];
    await prisma.paymentEvent.create({data:{provider:"stripe",bookingId:id,providerEventId:e.providerEventId,type:e.type,
      status:"PROCESSED",sessionId:e.sessionId,paymentIntentId:e.paymentIntentId,amountCents:p.totalCents,currency:"zar"}});
  }
  return id;
}
async function referred(held=false){
  const referrer=await person(),referee=await person(),code=await referralCodeFor(referrer);
  assert.ok(code);assert.ok((await claimReferral({refereeId:referee,code})).ok);
  const r=await prisma.referral.findUniqueOrThrow({where:{refereeId:referee}});
  if(held)await prisma.referral.update({where:{id:r.id},data:{heldForReview:true}});
  return {id:r.id,referrer,referee};
}
const credits=(id:string)=>prisma.rewardEntry.findMany({where:{referralId:id},orderBy:{reference:"asc"}});
after(async()=>{
  try{
    const bookings=await prisma.booking.findMany({where:{userId:{in:userIds}},select:{id:true}});
    await prisma.paymentEvent.deleteMany({where:{bookingId:{in:bookings.map(b=>b.id)}}});
    await prisma.paystackAttempt.deleteMany({where:{bookingId:{in:bookings.map(b=>b.id)}}});
    await prisma.rewardEntry.deleteMany({where:{userId:{in:userIds}}});
    await prisma.referral.deleteMany({where:{OR:[{referrerId:{in:userIds}},{refereeId:{in:userIds}}]}});
    await prisma.booking.deleteMany({where:{userId:{in:userIds}}});
    await prisma.user.deleteMany({where:{id:{in:userIds}}});
  }finally{await prisma.$disconnect();}
});

test("verified tier and mission history uses exact persisted charge evidence; ambiguous tier does not pay",async()=>{
  const owner=await person(),live=await order(owner);
  await order(owner,"unknown","RIDE");await order(owner,"unknown","RIDE");await order(owner,"sandbox","RIDE");
  const p=await rewardProgress(owner);
  assert.equal(p.tier.ordersInWindow,1);assert.equal(p.tier.tier,"bronze");assert.equal(p.historyReviewRequired,true);
  assert.equal(p.missions.find(m=>m.id==="both-services")?.complete,false);
  const r=await earnOnCompletion(live);
  assert.equal(r.cashbackCents,0);assert.equal(r.welcomeCents,0);
  assert.equal(await prisma.rewardEntry.count({where:{userId:owner,kind:"ORDER_CASHBACK"}}),0);
  assert.equal(await prisma.rewardEntry.count({where:{userId:owner,kind:"MISSION"}}),2);
});

test("racing earnings create only a single cashback, welcome and each proven mission",async()=>{
  const owner=await person(),live=await order(owner);
  const attempts=await Promise.allSettled(Array.from({length:5},()=>earnOnCompletion(live)));
  assert.ok(attempts.some(a=>a.status==="fulfilled"));
  // Retry after serializable conflicts, not after claiming an uncertain grant.
  await earnOnCompletion(live);
  const all=await prisma.rewardEntry.findMany({where:{userId:owner}});
  assert.equal(all.filter(c=>c.kind==="ORDER_CASHBACK").length,1);
  assert.equal(all.filter(c=>c.kind==="WELCOME").length,1);
  assert.equal(all.filter(c=>c.kind==="MISSION").length,2);
  assert.equal(new Set(all.map(c=>c.reference)).size,all.length);
});

test("qualification and mature release are atomic under concurrent requests",async()=>{
  const r=await referred(),id=await order(r.referee);
  const results=await Promise.allSettled(Array.from({length:5},()=>qualifyReferral(r.referee,id,now)));
  assert.ok(results.some(a=>a.status==="fulfilled"&&a.value?.referralId===r.id));
  assert.deepEqual((await credits(r.id)).map(c=>c.status),["PENDING","PENDING"]);
  assert.equal((await prisma.referral.findUniqueOrThrow({where:{id:r.id}})).status,"QUALIFIED");
  await releaseMaturedReferrals(now);
  assert.deepEqual((await credits(r.id)).map(c=>c.status),["PENDING","PENDING"]);
  await Promise.allSettled(Array.from({length:4},()=>releaseMaturedReferrals(future)));
  await releaseMaturedReferrals(future);
  assert.deepEqual((await credits(r.id)).map(c=>c.status),["POSTED","POSTED"]);
  assert.equal((await prisma.referral.findUniqueOrThrow({where:{id:r.id}})).status,"REWARDED");
});

test("qualified held approval refuses before hold and exact evidence; one later decision",async()=>{
  const r=await referred(true);
  assert.ok("blocked" in (await decideHeldReferral({referralId:r.id,approve:true,reason:"Synthetic review",now}))!);
  const id=await order(r.referee);
  await qualifyReferral(r.referee,id,now);
  assert.ok("blocked" in (await decideHeldReferral({referralId:r.id,approve:true,reason:"Synthetic review",now}))!);
  assert.equal((await credits(r.id)).length,0);
  const foreign=await person();
  await prisma.booking.update({where:{id},data:{userId:foreign}});
  assert.ok("blocked" in (await decideHeldReferral({referralId:r.id,approve:true,reason:"Synthetic review",now:future}))!);
  await prisma.booking.update({where:{id},data:{userId:r.referee}});
  assert.deepEqual(await decideHeldReferral({referralId:r.id,approve:true,reason:"Synthetic review",now:future}),{approved:true});
  const approved=await credits(r.id);assert.deepEqual(approved.map(c=>c.status),["POSTED","POSTED"]);
  assert.ok(approved.every(c=>c.reason.includes("Synthetic review")));
  assert.match(JSON.stringify((await prisma.referral.findUniqueOrThrow({where:{id:r.id}})).riskFlags),/"decision"/);
});

test("unverified refund flag keeps both credits held; matched full live refund voids both atomically",async()=>{
  const r=await referred(),id=await order(r.referee);
  await qualifyReferral(r.referee,id,now);
  const b=await prisma.booking.update({where:{id},data:{paymentStatus:"REFUNDED"}});
  await releaseMaturedReferrals(future);
  assert.deepEqual((await credits(r.id)).map(c=>c.status),["PENDING","PENDING"]);
  assert.equal((await prisma.referral.findUniqueOrThrow({where:{id:r.id}})).status,"QUALIFIED");
  await prisma.paymentEvent.create({data:{bookingId:id,provider:"stripe",providerEventId:`evt_refund_${id}`,type:"charge.refunded",
    status:"PROCESSED",paymentIntentId:b.stripePaymentIntentId,amountCents:b.totalCents,currency:"zar",detail:VERIFIED_FULL_LIVE_REFUND}});
  await releaseMaturedReferrals(future);
  assert.deepEqual((await credits(r.id)).map(c=>c.status),["VOIDED","VOIDED"]);
  assert.equal((await prisma.referral.findUniqueOrThrow({where:{id:r.id}})).status,"REJECTED");
});

test("conflicting existing reference rolls back qualification and does not create a partial pair",async()=>{
  const r=await referred(),id=await order(r.referee),foreign=await person();
  await prisma.rewardEntry.create({data:{userId:foreign,kind:"REFERRAL_REFERRER",amountCents:2500,reason:"Synthetic conflict",
    reference:`referral:${r.id}:referrer`,status:"PENDING",referralId:r.id,bookingId:id}});
  await assert.rejects(()=>qualifyReferral(r.referee,id,now),/requires reconciliation/);
  assert.equal((await prisma.referral.findUniqueOrThrow({where:{id:r.id}})).status,"PENDING");
  const rows=await credits(r.id);assert.equal(rows.length,1);assert.equal(rows[0].userId,foreign);
});

test("pending refund evidence blocks a paid row from creating new credit",async()=>{
  const owner=await person(),id=await order(owner);
  await prisma.booking.update({where:{id},data:{aiAgentLog:{payment:{receiptMode:"live",provider:"stripe"},refund:{status:"pending"}}}});
  assert.equal((await earnOnCompletion(id)).cashbackCents,0);
  assert.equal(await prisma.rewardEntry.count({where:{userId:owner}}),0);
  assert.equal((await rewardProgress(owner)).historyReviewRequired,true);
});

test("oversized history fails closed instead of reporting a partial count or granting welcome",async()=>{
  const owner=await person(),id=await order(owner);
  await prisma.booking.createMany({data:Array.from({length:500},()=>({userId:owner,type:"GROCERY",status:"COMPLETED",
    paymentStatus:"PAID",total:1,totalCents:100,currency:"zar"}))});
  await assert.rejects(()=>rewardProgress(owner),/history is incomplete/);
  await assert.rejects(()=>earnOnCompletion(id),/history is incomplete/);
  assert.equal(await prisma.rewardEntry.count({where:{userId:owner}}),0);
});

test("old plan-less referral stays untouched while newer exact plan releases; rates cannot rewrite the promise",async()=>{
  const old=await referred(),oldId=await order(old.referee);
  await prisma.referral.update({where:{id:old.id},data:{status:"QUALIFIED",qualifiedAt:now,qualifiedBookingId:oldId}});
  const fresh=await referred(true),freshId=await order(fresh.referee);
  await qualifyReferral(fresh.referee,freshId,now);
  const previous=process.env.NOWWW_REWARD_REFERRER_CENTS;
  try{
    process.env.NOWWW_REWARD_REFERRER_CENTS="10";
    assert.deepEqual(await decideHeldReferral({referralId:fresh.id,approve:true,reason:"Synthetic frozen plan",now:future}),{approved:true});
    assert.deepEqual((await credits(fresh.id)).map(c=>c.amountCents),[2500,2500]);
  }finally{process.env.NOWWW_REWARD_REFERRER_CENTS=previous;}
  await releaseMaturedReferrals(future);
  assert.equal((await prisma.referral.findUniqueOrThrow({where:{id:old.id}})).status,"QUALIFIED");
  assert.equal((await credits(old.id)).length,0);
});

test("persisted customer projection distinguishes exact full refund and pending refund operational hold",async()=>{
  const owner=await person(),id=await order(owner);
  const {customerPaymentReviews}=await import("../../lib/customer-payment-review");
  const {operationalPaymentGuard}=await import("../../lib/payment-provenance-server");
  const row=await prisma.booking.findUniqueOrThrow({where:{id}});
  assert.ok(await operationalPaymentGuard(row));
  await prisma.paymentEvent.create({data:{bookingId:id,provider:"stripe",providerEventId:`evt_pending_${id}`,type:"charge.refunded",
    status:"RECEIVED",paymentIntentId:row.stripePaymentIntentId,amountCents:row.totalCents,currency:"zar"}});
  assert.equal(await operationalPaymentGuard(row),null);
  assert.equal((await customerPaymentReviews(owner,[id],[{id,paymentStatus:"PAID"}])).get(id),"REFUND_REVIEW");
  await prisma.booking.update({where:{id},data:{paymentStatus:"REFUNDED"}});
  assert.equal((await customerPaymentReviews(owner,[id],[{id,paymentStatus:"REFUNDED"}])).get(id),"REFUND_REVIEW");
  await prisma.paymentEvent.update({where:{providerEventId:`evt_pending_${id}`},data:{status:"PROCESSED",detail:VERIFIED_FULL_LIVE_REFUND}});
  assert.equal((await customerPaymentReviews(owner,[id],[{id,paymentStatus:"REFUNDED"}])).get(id),"CLEAR");
});

test("posted history is held without deleting it; newly verified awards remain spendable",async()=>{
 const {rewardBalance,reserveCredit}=await import("../../lib/rewards/ledger");
 const owner=await person(),legacy=await order(owner,"unknown");
 await prisma.rewardEntry.create({data:{userId:owner,kind:"ORDER_CASHBACK",status:"POSTED",amountCents:2500,
   reason:"Historical synthetic award",reference:`cashback:${legacy}`,bookingId:legacy,ruleId:"legacy"}});
 const b=await rewardBalance(owner);
 assert.equal(b.availableCents,0);assert.equal(b.reviewCents,2500);assert.equal(b.reviewLotCount,1);
 assert.equal((await reserveCredit({userId:owner,bookingId:"synthetic-destination",requestedCents:500,orderTotalCents:10000})).ok,false);
 assert.equal(await prisma.rewardEntry.count({where:{userId:owner}}),1);
 const clean=await person(),id=await order(clean);
 await earnOnCompletion(id);const verified=await rewardBalance(clean);
 assert.ok(verified.availableCents>0);assert.equal(verified.reviewCents,0);
});

test("serializable reservation requires proven exact owner and rejects foreign movement without changing the order",async()=>{
 const {grantReward,rewardBalance}=await import("../../lib/rewards/ledger");
 const {applyCreditToBooking}=await import("../../lib/rewards/redemption");
 const {verifyRewardReservation}=await import("../../lib/rewards/lot-provenance");
 const owner=await person(),foreign=await person();
 const lot=await grantReward({userId:owner,amountCents:5000,kind:"OPERATOR_GRANT",reason:"Synthetic operator award",reference:`operator:${owner}`,
   authorization:{source:"OPERATOR_AUTHORIZED",actor:"operator@example.invalid"}});
 assert.ok(lot);
 const b=await prisma.booking.create({data:{userId:owner,type:"RIDE",status:"PENDING",paymentStatus:"UNPAID",total:100,totalCents:10000,currency:"zar"}});
 const result=await applyCreditToBooking({bookingId:b.id,userId:owner,requestedCents:2000});assert.equal(result.ok,true);
 let after=await prisma.booking.findUniqueOrThrow({where:{id:b.id}});
 assert.equal(after.creditAppliedCents,2000);assert.equal(await verifyRewardReservation(prisma,after),true);
 await prisma.rewardEntry.create({data:{userId:foreign,amountCents:-100,kind:"REDEMPTION",status:"RESERVED",lotId:lot.id,
   reason:"Synthetic corrupt foreign movement",reference:`foreign:${b.id}`,bookingId:b.id}});
 assert.equal(await verifyRewardReservation(prisma,after),false);
 const balance=await rewardBalance(owner);assert.equal(balance.availableCents,0);assert.equal(balance.reviewReservedCents,2000);
 after=await prisma.booking.findUniqueOrThrow({where:{id:b.id}});assert.equal(after.creditAppliedCents,2000);
});

test("positive return is not spendable until a matched full live refund is persisted",async()=>{
 const {grantReward,reserveCredit,commitReservation,refundRedeemedCredit,rewardBalance}=await import("../../lib/rewards/ledger");
 const owner=await person(),id=await order(owner);
 await grantReward({userId:owner,amountCents:5000,kind:"OPERATOR_GRANT",reason:"Synthetic credit",reference:`operator:${owner}`,authorization:{source:"OPERATOR_AUTHORIZED",actor:"operator@example.invalid"}});
 assert.equal((await reserveCredit({userId:owner,bookingId:id,requestedCents:2000,orderTotalCents:20000})).ok,true);
 await commitReservation(id);
 const b=await prisma.booking.update({where:{id},data:{paymentStatus:"REFUNDED"}});
 assert.equal(await refundRedeemedCredit(id),2000);
 const held=await rewardBalance(owner);assert.equal(held.availableCents,0);assert.equal(held.reviewCents,5000);
 await prisma.paymentEvent.create({data:{bookingId:id,provider:"stripe",providerEventId:`evt_return_${id}`,type:"charge.refunded",status:"PROCESSED",
    paymentIntentId:b.stripePaymentIntentId,amountCents:b.totalCents,currency:"zar",detail:VERIFIED_FULL_LIVE_REFUND}});
 assert.equal((await rewardBalance(owner)).availableCents,5000);
});

test("late verified referral refund appends exact unreserved remainders once and preserves shortfall",async()=>{
 const {reconcileLateReferralRefunds}=await import("../../lib/rewards/referrals");
 const {reserveCredit,commitReservation,rewardBalance}=await import("../../lib/rewards/ledger");
 const r=await referred(),id=await order(r.referee),past=new Date(now.getTime()-8*86_400_000);
 await prisma.booking.update({where:{id},data:{createdAt:past}});
 await qualifyReferral(r.referee,id,past);await releaseMaturedReferrals(now);
 assert.equal((await rewardBalance(r.referrer)).availableCents,2500);
 assert.equal((await reserveCredit({userId:r.referrer,bookingId:"synthetic-spent-referral",requestedCents:1000,orderTotalCents:10000})).ok,true);
 await commitReservation("synthetic-spent-referral");
 const b=await prisma.booking.update({where:{id},data:{paymentStatus:"REFUNDED"}});
 assert.equal((await rewardBalance(r.referrer)).reviewCents,1500);
 const before=await reconcileLateReferralRefunds(now);assert.equal(before.reconciled,0);
 await prisma.paymentEvent.create({data:{bookingId:id,provider:"stripe",providerEventId:`evt_late_${id}`,type:"charge.refunded",
    status:"PROCESSED",paymentIntentId:b.stripePaymentIntentId,amountCents:b.totalCents,currency:"zar",detail:VERIFIED_FULL_LIVE_REFUND}});
 const outcomes=await Promise.allSettled([reconcileLateReferralRefunds(now),reconcileLateReferralRefunds(now)]);
 assert.ok(outcomes.some(o=>o.status==="fulfilled"&&o.value.reconciled===1));
 assert.deepEqual(await reconcileLateReferralRefunds(now),{reconciled:0,clawedBackCents:0,shortfallCents:0});
 const row=await prisma.referral.findUniqueOrThrow({where:{id:r.id}});
 assert.equal(row.status,"REWARDED");assert.match(JSON.stringify(row.riskFlags),/"shortfallCents":1000/);
 const entries=await credits(r.id);assert.equal(entries.filter(c=>c.kind==="CLAWBACK").length,2);
 assert.equal(entries.filter(c=>c.kind==="CLAWBACK").reduce((sum,c)=>sum-c.amountCents,0),4000);
 assert.equal(entries.filter(c=>c.amountCents>0&&c.status==="POSTED").length,2);
 assert.equal((await rewardBalance(r.referrer)).availableCents,0);
});

test("a verified provider charge against unproven applied credit records a durable review, not a paid order",async()=>{
 const {guardVerifiedCommerceSettlement,CommerceSettlementReviewError}=await import("../../lib/commerce-payment-snapshot");
 const owner=await person(),id=randomUUID();
 const b=await prisma.booking.create({data:{id,userId:owner,type:"RIDE",status:"PENDING",paymentStatus:"PENDING",total:100,totalCents:10000,
  currency:"zar",creditAppliedCents:1000,paymentProvider:"stripe",stripeSessionId:`cs_live_${id.replaceAll("-","_")}`}});
 const receipt={provider:"stripe" as const,mode:"live",reference:b.stripeSessionId!,paymentIntentId:"pi_synthetic_review",amountCents:9000,currency:"zar"};
 for(let i=0;i<2;i++)await assert.rejects(()=>guardVerifiedCommerceSettlement(b,receipt),CommerceSettlementReviewError);
 assert.equal(await prisma.paymentEvent.count({where:{bookingId:id,status:"NEEDS_REVIEW",type:"settlement.snapshot_review"}}),1);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id}})).paymentStatus,"PENDING");
});

async function creditedPayment(provider:"stripe"|"paystack"="stripe"){
 const {grantReward}=await import("../../lib/rewards/ledger");
 const {applyCreditToBooking}=await import("../../lib/rewards/redemption");
 const {canonicalPaystackReference}=await import("../../lib/payment-provenance");
 const owner=await person(),id=randomUUID();
 const lot=await grantReward({userId:owner,amountCents:5000,kind:"OPERATOR_GRANT",reason:"Synthetic atomic settlement",
   reference:`operator:${owner}`,authorization:{source:"OPERATOR_AUTHORIZED",actor:"operator@example.invalid"}});
 assert.ok(lot);
 await prisma.booking.create({data:{id,userId:owner,type:"RIDE",status:"PENDING",paymentStatus:"UNPAID",total:100,totalCents:10000,currency:"zar"}});
 assert.equal((await applyCreditToBooking({bookingId:id,userId:owner,requestedCents:2000})).ok,true);
 const reference=provider==="stripe"?`cs_live_${id.replaceAll("-","_")}`:canonicalPaystackReference(id,"live");
 const paymentIntentId=provider==="stripe"?`pi_${id.replaceAll("-","_")}`:"999"+Date.now()+Math.floor(Math.random()*1000);
 const row=await prisma.booking.update({where:{id},data:{paymentStatus:"PENDING",paymentProvider:provider,...(provider==="stripe"?{stripeSessionId:reference}:{})}});
 if(provider==="paystack")await prisma.paystackAttempt.create({data:{bookingId:id,reference,amountCents:8000,currency:"ZAR",mode:"live",status:"PENDING"}});
 return {owner,id,lot,row,receipt:{provider,bookingId:id,ownerId:owner,reference,paymentIntentId,amountCents:8000,currency:"zar",mode:"live"}};
}
const debitRows=(id:string)=>prisma.rewardEntry.findMany({where:{bookingId:id,kind:"REDEMPTION",amountCents:{lt:0}}});
test("verified credited Stripe settlement commits exact debit and PAID atomically; concurrent retries spend once",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const f=await creditedPayment();
 const runs=await Promise.allSettled(Array.from({length:4},()=>settleLiveRewardPayment(f.row,f.receipt,"webhook")));
 assert.equal(runs.filter(r=>r.status==="fulfilled"&&r.value.changed).length,1);
 const repeat=await settleLiveRewardPayment(f.row,f.receipt,"stripe");assert.equal(repeat.changed,false);
 assert.equal(repeat.row.paymentStatus,"PAID");
 const debits=await debitRows(f.id);assert.equal(debits.length,1);assert.equal(debits[0].status,"POSTED");
 assert.equal(debits[0].amountCents,-2000);
 assert.match(JSON.stringify(repeat.row.aiAgentLog),/reward-settlement-v1/);
 assert.equal(await prisma.paymentEvent.count({where:{bookingId:f.id,type:"settlement.snapshot_review"}}),0);
});
test("credited Paystack path binds the original attempt and a repeated receipt does not spend twice",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const f=await creditedPayment("paystack");
 assert.equal((await settleLiveRewardPayment(f.row,f.receipt,"paystack")).changed,true);
 assert.equal((await settleLiveRewardPayment(f.row,f.receipt,"paystack")).changed,false);
 assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["POSTED"]);
 const bad={...f.receipt,paymentIntentId:"123456789"};
 await assert.rejects(()=>settleLiveRewardPayment(f.row,bad,"paystack"),/Payment requires review/);
 assert.equal(await prisma.paymentEvent.count({where:{bookingId:f.id,type:"settlement.snapshot_review"}}),1);
});
test("failure after debits are updated rolls back both the debits and PAID; retry can complete",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const f=await creditedPayment();
 // The local fault is narrowly scoped to this synthetic UUID. Other test data
 // and production are never touched.
 assert.match(f.id,/^[a-f0-9-]+$/);
 await prisma.$executeRawUnsafe(`CREATE FUNCTION ci_fail_credit_paid() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.id = '${f.id}' AND NEW."paymentStatus" = 'PAID' THEN RAISE EXCEPTION 'synthetic paid write failure'; END IF;
 RETURN NEW; END $$`);
 await prisma.$executeRawUnsafe('CREATE TRIGGER ci_fail_credit_paid BEFORE UPDATE ON "Booking" FOR EACH ROW EXECUTE FUNCTION ci_fail_credit_paid()');
 try{
   await assert.rejects(()=>settleLiveRewardPayment(f.row,f.receipt,"stripe"));
   assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["RESERVED"]);
   assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:f.id}})).paymentStatus,"PENDING");
   assert.equal(await prisma.paymentEvent.count({where:{bookingId:f.id,type:"settlement.snapshot_review"}}),0);
 }finally{
   await prisma.$executeRawUnsafe('DROP TRIGGER ci_fail_credit_paid ON "Booking"');
   await prisma.$executeRawUnsafe('DROP FUNCTION ci_fail_credit_paid()');
 }
 assert.equal((await settleLiveRewardPayment(f.row,f.receipt,"stripe")).changed,true);
});
test("reservation lost before transactional settlement records a durable hold and no operational release",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const f=await creditedPayment();
 await prisma.rewardEntry.updateMany({where:{bookingId:f.id,kind:"REDEMPTION"},data:{status:"VOIDED"}});
 for(let i=0;i<2;i++)await assert.rejects(()=>settleLiveRewardPayment(f.row,f.receipt,"stripe"),/Payment requires review/);
 const current=await prisma.booking.findUniqueOrThrow({where:{id:f.id}});
 assert.equal(current.paymentStatus,"PENDING");assert.equal(current.paidAt,null);assert.equal(current.dispatchOpenedAt,null);
 assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["VOIDED"]);
 assert.equal(await prisma.paymentEvent.count({where:{bookingId:f.id,type:"settlement.snapshot_review",status:"NEEDS_REVIEW"}}),1);
});
test("legacy paid discount without exact commit evidence stays historical and is held, never backfilled",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const f=await creditedPayment();
 await prisma.booking.update({where:{id:f.id},data:{paymentStatus:"PAID",paidAt:new Date()}});
 await assert.rejects(()=>settleLiveRewardPayment(f.row,f.receipt,"stripe"),/Payment requires review/);
 assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["RESERVED"]);
 const current=await prisma.booking.findUniqueOrThrow({where:{id:f.id}});
 assert.equal(current.paymentStatus,"PAID");assert.doesNotMatch(JSON.stringify(current.aiAgentLog),/reward-settlement-v1/);
 assert.equal(await prisma.paymentEvent.count({where:{bookingId:f.id,type:"settlement.snapshot_review"}}),1);
});
test("cancelled race leaves released credit and no new PAID state for the normal refund retry",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const f=await creditedPayment();
 await prisma.$transaction([
   prisma.rewardEntry.updateMany({where:{bookingId:f.id,kind:"REDEMPTION"},data:{status:"VOIDED"}}),
   prisma.booking.update({where:{id:f.id},data:{status:"CANCELLED",creditAppliedCents:0}}),
 ]);
 await assert.rejects(()=>settleLiveRewardPayment(f.row,f.receipt,"stripe"),/Recheck the verified payment/);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:f.id}})).paymentStatus,"PENDING");
 assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["VOIDED"]);
});

test("provider entry point holds a mismatched owner and never posts PAID, ledger or notice",async()=>{
 const {markBookingPaid}=await import("../../lib/payments");
 const f=await creditedPayment();
 await assert.rejects(()=>markBookingPaid({bookingId:f.id,stripeSessionId:f.receipt.reference,stripePaymentIntentId:f.receipt.paymentIntentId,
   mode:"webhook",provider:"stripe",verifiedPaymentMode:"live",verifiedSettlement:{...f.receipt,ownerId:"foreign"}}),/Payment requires review/);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:f.id}})).paymentStatus,"PENDING");
 assert.equal(await prisma.ledgerEntry.count({where:{bookingId:f.id}}),0);
 assert.equal(await prisma.notification.count({where:{userId:f.owner}}),0);
 assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["RESERVED"]);
});
test("exact charge evidence is held when the posted credit debit has subsequently been damaged",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const {readFinancialProvenance,operationalPaymentGuard}=await import("../../lib/payment-provenance-server");
 const {customerPaymentReviews}=await import("../../lib/customer-payment-review");
 const f=await creditedPayment();
 const result=await settleLiveRewardPayment(f.row,f.receipt,"stripe");
 await prisma.paymentEvent.create({data:{bookingId:f.id,provider:"stripe",providerEventId:`evt_credit_${f.id}`,
   type:"checkout.session.completed",status:"PROCESSED",sessionId:f.receipt.reference,paymentIntentId:f.receipt.paymentIntentId,
   amountCents:8000,currency:"zar"}});
 assert.equal((await readFinancialProvenance(f.id)).verdict.kind,"LIVE_VERIFIED");
 assert.ok(await operationalPaymentGuard(result.row));
 assert.equal((await customerPaymentReviews(f.owner,[f.id],[{id:f.id,paymentStatus:"PAID"}])).get(f.id),"CLEAR");
 await prisma.rewardEntry.updateMany({where:{bookingId:f.id,kind:"REDEMPTION"},data:{status:"VOIDED"}});
 assert.equal((await readFinancialProvenance(f.id)).verdict.reason,"REWARD_DEBIT_MISMATCH");
 assert.equal(await operationalPaymentGuard(result.row),null);
 assert.equal((await customerPaymentReviews(f.owner,[f.id],[{id:f.id,paymentStatus:"PAID"}])).get(f.id),"HELD");
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:f.id}})).paymentStatus,"PAID");
});

test("held charge remains blocked after a credit amount becomes zero; no new checkout or release",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const {requireNoSettlementSnapshotReview}=await import("../../lib/commerce-payment-snapshot");
 const {markBookingPaid}=await import("../../lib/payments");
 const f=await creditedPayment();
 await prisma.rewardEntry.updateMany({where:{bookingId:f.id,kind:"REDEMPTION"},data:{status:"VOIDED"}});
 await assert.rejects(()=>settleLiveRewardPayment(f.row,f.receipt,"stripe"),/Payment requires review/);
 const zero=await prisma.booking.update({where:{id:f.id},data:{creditAppliedCents:0}});
 await assert.rejects(()=>requireNoSettlementSnapshotReview(zero),/Payment requires review/);
 await assert.rejects(()=>markBookingPaid({bookingId:f.id,stripeSessionId:f.receipt.reference,stripePaymentIntentId:f.receipt.paymentIntentId,
  mode:"webhook",provider:"stripe",verifiedPaymentMode:"live",verifiedSettlement:{...f.receipt,amountCents:10000}}),/Payment requires review/);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:f.id}})).paymentStatus,"PENDING");
 assert.equal(await prisma.ledgerEntry.count({where:{bookingId:f.id}}),0);
});

test("refund or review evidence arriving before a late credited charge prevents operational release",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const stripe=await creditedPayment();
 await prisma.paymentEvent.create({data:{bookingId:stripe.id,provider:"stripe",providerEventId:`evt_early_refund_${stripe.id}`,
   type:"charge.refunded",status:"RECEIVED",paymentIntentId:stripe.receipt.paymentIntentId,amountCents:8000,currency:"zar"}});
 await assert.rejects(()=>settleLiveRewardPayment(stripe.row,stripe.receipt,"stripe"),/Payment requires review/);
 const paystack=await creditedPayment("paystack");
 await prisma.paystackAttempt.update({where:{bookingId:paystack.id},data:{refundStatus:"pending"}});
 await assert.rejects(()=>settleLiveRewardPayment(paystack.row,paystack.receipt,"paystack"),/Payment requires review/);
 for(const f of [stripe,paystack]){
   assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:f.id}})).paymentStatus,"PENDING");
   assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["RESERVED"]);
   assert.equal(await prisma.paymentEvent.count({where:{bookingId:f.id,type:"settlement.snapshot_review"}}),1);
 }
});

test("synthetic Stripe webhook to database settles one credit purchase and verifies duplicate receipts without additional ledger",async()=>{
 const {receiveStripeEvent}=await import("../../lib/payments");
 const {readFinancialProvenance}=await import("../../lib/payment-provenance-server");
 const f=await creditedPayment();
 const event={id:`evt_credit_a_${f.id}`,type:"checkout.session.completed",data:{object:{
   id:f.receipt.reference,object:"checkout.session",livemode:true,payment_status:"paid",status:"complete",amount_total:8000,
   currency:"zar",payment_intent:f.receipt.paymentIntentId,metadata:{bookingId:f.id,userId:f.owner}}}};
 assert.equal((await receiveStripeEvent(event as never)).status,"PROCESSED");
 const count=await prisma.ledgerEntry.count({where:{bookingId:f.id}});
 assert.ok(count>0);
 assert.equal((await receiveStripeEvent(event as never)).duplicate,true);
 assert.equal((await receiveStripeEvent({...event,id:`evt_credit_b_${f.id}`} as never)).status,"PROCESSED");
 assert.equal(await prisma.ledgerEntry.count({where:{bookingId:f.id}}),count);
 const ledger=await prisma.ledgerEntry.findMany({where:{bookingId:f.id}});
 assert.equal(ledger.find(e=>e.entryType==="CHARGE")?.amountCents,8000);
 assert.equal(ledger.find(e=>e.entryType==="REWARD_CREDIT")?.amountCents,2000);
 assert.equal(ledger.reduce((sum,e)=>sum+e.amountCents,0),0);
 assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["POSTED"]);
 assert.equal((await readFinancialProvenance(f.id)).verdict.kind,"LIVE_VERIFIED");
 assert.equal(await prisma.bookingEvent.count({where:{bookingId:f.id,event:"PAYMENT_CONFIRMED"}}),1);
});

test("ledger insert and payment audit are atomic with credited payment and can retry after a local fault",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 for(const table of ["LedgerEntry","BookingEvent"]){
   const f=await creditedPayment();
   assert.match(f.id,/^[a-f0-9-]+$/);
   await prisma.$executeRawUnsafe(`CREATE FUNCTION ci_fail_atomic_post() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
     IF NEW."bookingId" = '${f.id}' THEN RAISE EXCEPTION 'synthetic atomic posting fault'; END IF;
     RETURN NEW; END $$`);
   await prisma.$executeRawUnsafe(`CREATE TRIGGER ci_fail_atomic_post BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION ci_fail_atomic_post()`);
   try{
     await assert.rejects(()=>settleLiveRewardPayment(f.row,f.receipt,"stripe"));
     assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:f.id}})).paymentStatus,"PENDING");
     assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["RESERVED"]);
     assert.equal(await prisma.ledgerEntry.count({where:{bookingId:f.id}}),0);
     assert.equal(await prisma.bookingEvent.count({where:{bookingId:f.id,event:"PAYMENT_CONFIRMED"}}),0);
   }finally{
     await prisma.$executeRawUnsafe(`DROP TRIGGER ci_fail_atomic_post ON "${table}"`);
     await prisma.$executeRawUnsafe('DROP FUNCTION ci_fail_atomic_post()');
   }
   assert.equal((await settleLiveRewardPayment(f.row,f.receipt,"stripe")).changed,true);
   assert.equal(await prisma.ledgerEntry.count({where:{bookingId:f.id}}),3);
   assert.equal(await prisma.bookingEvent.count({where:{bookingId:f.id,event:"PAYMENT_CONFIRMED"}}),1);
   assert.equal((await settleLiveRewardPayment(f.row,f.receipt,"stripe")).changed,false);
 }
});

test("existing partial ledger is held without overwriting or silently balancing it",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const f=await creditedPayment();
 const prior=await prisma.ledgerEntry.create({data:{bookingId:f.id,entryType:"CHARGE",account:"CUSTOMER",amountCents:1,currency:"zar",reference:`${f.id}:charge`}});
 await assert.rejects(()=>settleLiveRewardPayment(f.row,f.receipt,"stripe"),/Payment requires review/);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:f.id}})).paymentStatus,"PENDING");
 assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["RESERVED"]);
 assert.deepEqual(await prisma.ledgerEntry.findMany({where:{bookingId:f.id}}),[prior]);
 assert.equal(await prisma.paymentEvent.count({where:{bookingId:f.id,type:"settlement.snapshot_review"}}),1);
});

test("damaged settlement ledger or missing audit holds the receipt and replay cannot repair it",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const {readFinancialProvenance,operationalPaymentGuard}=await import("../../lib/payment-provenance-server");
 const {customerPaymentReviews}=await import("../../lib/customer-payment-review");
 for(const damage of ["ledger","audit"]){
   const f=await creditedPayment();
   const result=await settleLiveRewardPayment(f.row,f.receipt,"stripe");
   await prisma.paymentEvent.create({data:{bookingId:f.id,provider:"stripe",providerEventId:`evt_atomic_${f.id}`,
     type:"checkout.session.completed",status:"PROCESSED",sessionId:f.receipt.reference,paymentIntentId:f.receipt.paymentIntentId,amountCents:8000,currency:"zar"}});
   assert.equal((await readFinancialProvenance(f.id)).verdict.kind,"LIVE_VERIFIED");
   if(damage==="ledger")await prisma.ledgerEntry.update({where:{reference:`${f.id}:charge`},data:{amountCents:8001}});
   else await prisma.bookingEvent.deleteMany({where:{bookingId:f.id,event:"PAYMENT_CONFIRMED"}});
   assert.equal((await readFinancialProvenance(f.id)).verdict.kind,"HELD");
   assert.equal(await operationalPaymentGuard(result.row),null);
   assert.equal((await customerPaymentReviews(f.owner,[f.id],[{id:f.id,paymentStatus:"PAID"}])).get(f.id),"HELD");
   await assert.rejects(()=>settleLiveRewardPayment(f.row,f.receipt,"stripe"),/Payment requires review/);
   assert.equal(await prisma.paymentEvent.count({where:{bookingId:f.id,type:"settlement.snapshot_review"}}),1);
   assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:f.id}})).paymentStatus,"PAID");
   assert.deepEqual((await debitRows(f.id)).map(d=>d.status),["POSTED"]);
   if(damage==="ledger")assert.equal((await prisma.ledgerEntry.findUniqueOrThrow({where:{reference:`${f.id}:charge`}})).amountCents,8001);
   else assert.equal(await prisma.bookingEvent.count({where:{bookingId:f.id,event:"PAYMENT_CONFIRMED"}}),0);
 }
});

test("credited completed order qualifies only while the actual posted debit and accounting proof remain exact",async()=>{
 const {settleLiveRewardPayment}=await import("../../lib/rewards/settle-payment");
 const {qualifyingHistory}=await import("../../lib/rewards/qualifying-history");
 const {verifiedRewardPaymentVerdict,rewardPaymentSelect}=await import("../../lib/rewards/payment-qualification");
 const f=await creditedPayment();
 await settleLiveRewardPayment(f.row,f.receipt,"stripe");
 await prisma.paymentEvent.create({data:{bookingId:f.id,provider:"stripe",providerEventId:`evt_qual_${f.id}`,
   type:"checkout.session.completed",status:"PROCESSED",sessionId:f.receipt.reference,paymentIntentId:f.receipt.paymentIntentId,amountCents:8000,currency:"zar"}});
 await prisma.booking.update({where:{id:f.id},data:{status:"COMPLETED"}});
 assert.deepEqual((await qualifyingHistory(f.owner)).verified.map(b=>b.id),[f.id]);
 await prisma.rewardEntry.updateMany({where:{bookingId:f.id,kind:"REDEMPTION"},data:{status:"VOIDED"}});
 const snapshot=await qualifyingHistory(f.owner);
 assert.equal(snapshot.verified.length,0);
 assert.deepEqual(snapshot.unresolved.map(b=>b.id),[f.id]);
 await prisma.booking.update({where:{id:f.id},data:{paymentStatus:"REFUNDED"}});
 await prisma.paymentEvent.create({data:{bookingId:f.id,provider:"stripe",providerEventId:`evt_qual_refund_${f.id}`,
   type:"charge.refunded",status:"PROCESSED",paymentIntentId:f.receipt.paymentIntentId,amountCents:8000,currency:"zar",detail:VERIFIED_FULL_LIVE_REFUND}});
 const row=await prisma.booking.findUniqueOrThrow({where:{id:f.id},select:rewardPaymentSelect});
 assert.equal(await verifiedRewardPaymentVerdict(prisma,row),"REVIEW");
});
