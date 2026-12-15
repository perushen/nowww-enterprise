import { cashPrepickupIssue } from "../lib/cash-live/prepickup-window";
import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";
import type { Identity,AppRole } from "../lib/auth/identity";
import { approvedCashTerms,cashAllocations,LIVE_CASH_PROVIDER,type CashConsent } from "../lib/cash-live/policy";
import { liveCashService } from "../lib/cash-live/service";
import { cashFulfilmentHandler } from "../lib/cash-live/fulfilment-http";
import { cashStaffHandler } from "../lib/cash-live/staff-http";
import { cashCustomerHandler } from "../lib/cash-live/customer-http";
import { CASH_INTAKE_WIRED } from "../lib/cash-live/release";
import { markBookingPaid, createStripeCheckout } from "../lib/payments";
import { createPaystackCheckout } from "../lib/paystack-payments";

assert.equal(process.env.DATABASE_URL,"postgresql://postgres@127.0.0.1:59439/nowww_live_cash_disposable");
process.env.PAYSTACK_SECRET_KEY="sk_test_fixture_only";
globalThis.fetch=()=>{ throw Error("No network is available to the cash test"); };
const now=new Date();
const vendorId="cod-fixture-vendor",storeId="cod-fixture-owner",buyerId="cod-fixture-buyer",driverUser="cod-fixture-general",oppUser="cod-fixture-stranger";
const pickup={address:"Synthetic fixture store",lat:-30.2061,lng:30.7951};
const dropoff={address:"Synthetic fixture door",lat:-30.2131,lng:30.8042};
const cashEnv={
  NODE_ENV:"production",VERCEL_ENV:"production",NOWWW_LIVE_COD_ENABLED:"true",
  NOWWW_LIVE_COD_TERMS:JSON.stringify({
    vendorId,merchantOwnerId:storeId,revision:"cod-test-contract-v1",
    custody:"MERCHANT_AGENT",goodsCommissionBps:2000,generalDeliveryShareBps:8000,orderCapCents:10000,
    expiresAt:new Date(now.getTime()+86_400_000).toISOString(),
  }),
};
function identity(id:string,role:AppRole,mode:Identity["mode"]="supabase"):Identity{
 return {userId:id,role,mode,name:"Synthetic",email:id+"@example.invalid",phone:"",supabaseId:mode==="supabase"?"synthetic-subject-"+id:null};
}
const buyer=identity(buyerId,"USER"), general=identity(driverUser,"DRIVER"), stranger=identity(oppUser,"DRIVER"),ops=identity("cod-fixture-ops","ADMIN");
const service=liveCashService(prisma,cashEnv,()=>new Date());
let passed=0;const pass=(s:string)=>{passed++;console.log("PASS "+s);};
const denied=(code:string,run:Promise<unknown>)=>assert.rejects(run,(err:unknown)=>err instanceof Error && "code" in err && err.code===code);
const consent=(review:Awaited<ReturnType<typeof service.review>>):CashConsent=>({...review,confirmed:true});
try{
 for(const [id,role] of [[buyerId,"USER"],[storeId,"VENDOR"],[driverUser,"DRIVER"],[oppUser,"DRIVER"],[ops.userId,"ADMIN"]] as const){
   await prisma.user.create({data:{id,role,phone:"fixture:"+id,email:id+"@example.invalid",name:"Synthetic "+role,supabaseId:"synthetic-"+id}});
 }
 await prisma.vendor.create({data:{id:vendorId,userId:storeId,businessName:"Synthetic authorized outlet",services:["GROCERY"],approvalStatus:"APPROVED",proposalOnly:false,pickupVerified:true}});
 const driver=await prisma.driver.create({data:{userId:driverUser,id:"cod-fixture-driver-row",vehicle:"Synthetic",approvalStatus:"APPROVED",status:"BUSY",
   currentLat:dropoff.lat,currentLng:dropoff.lng,locationUpdatedAt:new Date(),locationAccuracy:8}});
 await prisma.driver.create({data:{userId:oppUser,id:"cod-fixture-other-row",vehicle:"Synthetic",approvalStatus:"APPROVED",status:"ONLINE",
   currentLat:dropoff.lat,currentLng:dropoff.lng,locationUpdatedAt:new Date(),locationAccuracy:8}});
 const prod=await prisma.product.create({data:{vendorId,id:"cod-fixture-product",name:"Synthetic rice 500 g",category:"Grocery",price:12.5,available:true,priceConfirmed:true}});
 async function order(id:string,override:Record<string,unknown>={}){
   return prisma.booking.create({data:{id,userId:buyerId,vendorId,type:"GROCERY",fulfillment:"delivery",
      currency:"zar",total:50.65,totalCents:5065,pickup,dropoff,status:"PENDING",paymentStatus:"UNPAID",
      merchantStatus:"AWAITING_PAYMENT",dispatchReady:false,otpCode:"980521",pickupCode:"730912",
      aiAgentLog:{testMode:false,source:"noah-commerce",transportCents:2565,route:{distanceKm:2.1,geometry:{type:"LineString",coordinates:[[pickup.lng,pickup.lat],[dropoff.lng,dropoff.lat]]}}},
      ...override,orderLines:{create:{id:id+"-1",vendorId,productId:prod.id,nameSnapshot:prod.name,unitCents:1250,quantity:2,lineTotalCents:2500,categorySnapshot:"GROCERY"}},
   }});
 }
 const first=await order("cod-fixture-first");
 const httpOrder=await order("cod-fixture-customer-http");
 const origin="https://nowww.co.za";
 const checkoutUrl=origin+"/api/checkout/cash-live";
 const httpEnv={...cashEnv,NOWWW_LIVE_COD_CUSTOMERS:buyerId};
 const deps={env:httpEnv,flowProven:true,origin,identity:async()=>buyer,limit:async()=>null,service};
 const read=(actorHandler=cashCustomerHandler(deps),id=httpOrder.id)=>actorHandler(new Request(checkoutUrl+"?bookingId="+id));
 const submit=(data:unknown,from=origin,actorHandler=cashCustomerHandler(deps))=>actorHandler(
   new Request(checkoutUrl,{method:"POST",headers:{origin:from,"content-type":"application/json"},body:JSON.stringify(data)}));
 assert.equal(CASH_INTAKE_WIRED,false);
 const lockedHandler=cashCustomerHandler({...deps,flowProven:CASH_INTAKE_WIRED,
   identity:async()=>{throw Error("Unreleased intake must not touch auth");}});
 assert.equal((await read(lockedHandler)).status,404);
 assert.equal((await submit({},origin,lockedHandler)).status,404);
 assert.equal((await read(cashCustomerHandler({...deps,env:{...httpEnv,VERCEL_ENV:"preview"}}))).status,404);
 pass("customer HTTP release latch and preview deny access without authenticating");
 assert.equal((await read(cashCustomerHandler({...deps,identity:async()=>null}))).status,401);
 assert.equal((await read(cashCustomerHandler({...deps,identity:async()=>identity("not-in-cohort","USER")}))).status,404);
 const strangerCustomer=identity("another-customer","USER");
 const wrongOwner=cashCustomerHandler({...deps,env:{...httpEnv,NOWWW_LIVE_COD_CUSTOMERS:buyerId+","+strangerCustomer.userId},identity:async()=>strangerCustomer});
 assert.equal((await read(wrongOwner)).status,404);
 assert.equal((await read(cashCustomerHandler({...deps,identity:async()=>identity(buyerId,"USER","demo")}))).status,401);
 const before=await read(); assert.equal(before.status,200);assert.equal(before.headers.get("cache-control"),"private, no-store");
 const h=await before.json();assert.equal(h.review.totalCents,5065);assert.equal(h.review.goodsCents,2500);
 const accepted={...h.review,confirmed:true};
 assert.equal((await submit(accepted,"https://elsewhere.example")).status,403);
 assert.equal((await submit({...accepted,confirmed:false})).status,400);
 assert.equal((await submit({...accepted,role:"ADMIN"})).status,400);
 assert.equal((await submit({...accepted,totalCents:5064,deliveryCents:2564})).status,409);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:httpOrder.id}})).paymentProvider,null);
 pass("customer HTTP requires a verified cohort owner, same-site consent, exact amount and typed fields");
 const choices=await Promise.all([submit(accepted),submit(accepted)]);
 assert.ok(choices.every(x=>x.status===200));
 const answers=await Promise.all(choices.map(r=>r.json()));
 assert.equal(answers.filter(x=>x.reused).length,1);
 assert.ok(answers.every(x=>x.paymentStatus==="UNPAID"&&x.dispatched===false));
 const restored=await (await read()).json();assert.deepEqual(restored,{available:true,selected:true,amountCents:5065,paymentStatus:"UNPAID"});
 assert.equal((await prisma.bookingEvent.count({where:{bookingId:httpOrder.id,event:"LIVE_CASH_SELECTED"}})),1);
 pass("customer HTTP retries once, reload restores selected cash and no payment or dispatch occurs");

 await denied("DISABLED",liveCashService(prisma,{}).review(buyer,first.id));
 await denied("DISABLED",liveCashService(prisma,{...cashEnv,VERCEL_ENV:"preview"}).review(buyer,first.id));
 await denied("TERMS",liveCashService(prisma,{...cashEnv,NOWWW_LIVE_COD_TERMS:"{}"}).review(buyer,first.id));
 assert.throws(()=>approvedCashTerms(cashEnv,new Date(now.getTime()+172_800_000)),{code:"TERMS"});pass("defaults, staging and expired or missing agreements are refused");
 await denied("ROLE",service.review(identity(buyerId,"USER","demo"),first.id));
 await denied("ORDER",service.review(identity("unrelated-buyer","USER"),first.id));
 await denied("ROLE",service.select(general,first.id,{} as CashConsent));pass("demo and wrong roles and booking ownership are refused");
 const old=await order("cod-fixture-expired",{createdAt:new Date(now.getTime()-700_000)});
 await denied("EXPIRED",service.review(buyer,old.id));
 const fixture=await order("cod-fixture-demo",{aiAgentLog:{testMode:true}});
 await denied("ELIGIBILITY",service.review(buyer,fixture.id));pass("expired quote and explicitly marked rehearsal order refused");
 await prisma.vendor.update({where:{id:vendorId},data:{proposalOnly:true}});
 await denied("ELIGIBILITY",service.review(buyer,first.id));
 await prisma.vendor.update({where:{id:vendorId},data:{proposalOnly:false}});
 const review=await service.review(buyer,first.id);
 await prisma.vendor.update({where:{id:vendorId},data:{acceptingOrders:false}});
 try {
   await denied("ELIGIBILITY",service.review(buyer,first.id));
   await denied("ELIGIBILITY",service.select(buyer,first.id,consent(review)));
   assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:first.id}})).paymentProvider,null);
   assert.equal(await prisma.bookingEvent.count({where:{bookingId:first.id,event:"LIVE_CASH_SELECTED"}}),0);
 } finally { await prisma.vendor.update({where:{id:vendorId},data:{acceptingOrders:true}}); }
 pass("pause blocks selecting cash even with a previously reviewed legacy order");
 assert.deepEqual([review.goodsCents,review.deliveryCents,review.totalCents,review.currency],[2500,2565,5065,"zar"]);
 await denied("REVIEW_CHANGED",service.select(buyer,first.id,{...consent(review),totalCents:5064}));
 const alteredTerms={...cashEnv,NOWWW_LIVE_COD_TERMS:cashEnv.NOWWW_LIVE_COD_TERMS.replace("contract-v1","contract-v2")};
 await denied("REVIEW_CHANGED",liveCashService(prisma,alteredTerms).select(buyer,first.id,consent(review)));
 await prisma.product.update({where:{id:prod.id},data:{priceConfirmed:false}});
 await denied("SHELF_CHANGED",service.select(buyer,first.id,consent(review)));
 await prisma.product.update({where:{id:prod.id},data:{priceConfirmed:true,available:false}});
 await denied("SHELF_CHANGED",service.select(buyer,first.id,consent(review)));
 await prisma.product.update({where:{id:prod.id},data:{available:true,price:12.51}});
 await denied("SHELF_CHANGED",service.select(buyer,first.id,consent(review)));
 await prisma.product.update({where:{id:prod.id},data:{price:12.5}});
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:first.id}})).paymentProvider,null);
 pass("wrong amount, changed terms, unconfirmed stock and revised shelf price rejected");
 const competing=await order("cod-fixture-competition");
 const competitorConsent=consent(await service.review(buyer,competing.id));
 const attempts=await Promise.allSettled([
  service.select(buyer,competing.id,competitorConsent),
  prisma.booking.updateMany({where:{id:competing.id,paymentProvider:null,paymentStatus:"UNPAID"},data:{paymentProvider:"paystack",paymentStatus:"PENDING"}})
 ]);
 const changed=(attempts[0].status==="fulfilled"?1:0)+(attempts[1].status==="fulfilled"?attempts[1].value.count:0);
 assert.equal(changed,1);pass("cash selection and electronic provider reservation cannot both win");
 const chosen=await Promise.all([service.select(buyer,first.id,consent(review)),service.select(buyer,first.id,consent(review))]);
 assert.equal(chosen.filter(x=>x.reused).length,1);
 const held=await prisma.booking.findUniqueOrThrow({where:{id:first.id}});
 assert.equal(held.paymentProvider,LIVE_CASH_PROVIDER);assert.equal(held.paymentStatus,"UNPAID");
 await assert.rejects(markBookingPaid({bookingId:first.id,mode:"webhook",provider:"stripe"}),/uses cash/);
 await assert.rejects(createStripeCheckout(first.id),/uses cash/);
 await assert.rejects(createPaystackCheckout(first.id),/another payment provider/);
 pass("ordinary online checkout and provider completion paths refuse the cash reservation");
 await denied("ROLE",service.collect(stranger,first.id,{confirmed:true,amountCents:5065,pin:"980521"}));
 pass("exact consent reserves cash once, with no prepayment or unauthorized collection");
 async function inDelivery(id:string){
  await prisma.booking.update({where:{id},data:{driverId:driver.id,status:"ARRIVED",pickupVerified:true}});
  await prisma.driver.update({where:{id:driver.id},data:{status:"BUSY",locationUpdatedAt:new Date()}});
 }
 // Advance fulfilment only as an explicit fixture; the merchant/dispatch
 // path that moves an unpaid real cash order is not connected by this test.
 await inDelivery(httpOrder.id);
 const staffDeps={requireTerms:()=>approvedCashTerms(cashEnv,new Date()),identify:async()=>general,
   limit:async()=>({allowed:true,shared:true,retryAfterSeconds:0}),service};
 const collect=cashStaffHandler("collect",staffDeps);
 const remit=cashStaffHandler("remit",{...staffDeps,identify:async()=>ops});
 const staffRequest=(path:string,body:unknown)=>new Request(origin+path,{method:"POST",
   headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});
 const collectPath="/api/drivers/jobs/cash-collect",remitPath="/api/admin/operations/cash-remit";
 const cashDrop={bookingId:httpOrder.id,confirmed:true,pin:"980521",amountCents:5065};
 const cashOffice={bookingId:httpOrder.id,confirmed:true,receiptRef:"CASH-HTTP-FIXTURE",amountCents:5065};
 assert.equal((await remit(staffRequest(remitPath,cashOffice))).status,409);
 assert.equal((await collect(staffRequest(collectPath,{...cashDrop,amountCents:4999}))).status,409);
 const collectedViaHttp=await (await collect(staffRequest(collectPath,cashDrop))).json();
 assert.deepEqual(collectedViaHttp,{ok:true,reused:false,receipt:{bookingId:httpOrder.id,amountCents:5065,custody:"WITH_GENERAL"}});
 const acceptedViaHttp=await (await remit(staffRequest(remitPath,cashOffice))).json();
 assert.deepEqual(acceptedViaHttp,{ok:true,reused:false,amountCents:5065,custody:"REMITTED"});
 assert.equal((await (await remit(staffRequest(remitPath,cashOffice))).json()).reused,true);
 pass("staff HTTP records physical-event fixtures once through the same database as web checkout; no ledger payout");
 await inDelivery(first.id);
 await denied("AMOUNT",service.collect(general,first.id,{confirmed:true,amountCents:5000,pin:"980521"}));
 const wrong=await service.collect(general,first.id,{confirmed:true,amountCents:5065,pin:"980520"});
 assert.equal(wrong.ok,false);assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:first.id}})).otpAttempts,1);
 await prisma.driver.update({where:{id:driver.id},data:{locationUpdatedAt:new Date(now.getTime()-1_000_000)}});
 await denied("LOCATION",service.collect(general,first.id,{confirmed:true,amountCents:5065,pin:"980521"}));
 await inDelivery(first.id);
 const receivers=await Promise.all([1,2].map(()=>service.collect(general,first.id,{confirmed:true,amountCents:5065,pin:"980521"})));
 assert.equal(receivers.filter(x=>x.reused).length,1);
 assert.ok(receivers.every(x=>x.ok && x.receipt.custody==="WITH_GENERAL"));
 const split=cashAllocations(review,approvedCashTerms(cashEnv,new Date()));
 assert.deepEqual([split.goodsCommissionCents,split.merchantAllocationCents,split.generalAllocationCents,split.deliveryMarginCents],[500,2000,2052,513]);
 assert.equal(split.signed.reduce((sum,x)=>sum+x.amountCents,0),0);
 for(const goods of [51,99,101,2500,8100])for(const delivery of [1,5,667])for(const bps of [0,1,2500,5000,10000]){
  const trial={...review,goodsCents:goods,deliveryCents:delivery,totalCents:goods+delivery};
  const rates={...approvedCashTerms(cashEnv,new Date()),goodsCommissionBps:bps,generalDeliveryShareBps:10000-bps};
  const x=cashAllocations(trial,rates);
  assert.equal(x.signed.reduce((t,e)=>t+e.amountCents,0),0);
  assert.ok(x.goodsCommissionCents>=0&&x.goodsCommissionCents<=goods);
  assert.ok(x.generalAllocationCents>=0&&x.generalAllocationCents<=delivery);
 }
 pass("bad count/PIN and stale location refused; exact collection once and 75 integer-cents splits balance");
 await denied("ROLE",service.remit(general,first.id,{confirmed:true,receiptRef:"CASH-TEST-R1",amountCents:5065}));
 await denied("REMIT",service.remit(identity(driverUser,"ADMIN"),first.id,{confirmed:true,receiptRef:"CASH-TEST-R1",amountCents:5065}));
 await denied("REMIT",service.remit(ops,first.id,{confirmed:true,receiptRef:"CASH-TEST-R1",amountCents:5000}));
 const remitted=await Promise.all([1,2].map(()=>service.remit(ops,first.id,{confirmed:true,receiptRef:"CASH-TEST-R1",amountCents:5065})));
 assert.equal(remitted.filter(x=>x.reused).length,1);
 const second=await order("cod-fixture-second");
 await service.select(buyer,second.id,consent(await service.review(buyer,second.id)));
 await inDelivery(second.id);
 await service.collect(general,second.id,{confirmed:true,amountCents:5065,pin:"980521"});
 await denied("REMIT",service.remit(ops,second.id,{confirmed:true,receiptRef:"CASH-TEST-R1",amountCents:5065}));
 pass("only Ops records exact remittance once and a second order cannot reuse its receipt");
 const events=await prisma.bookingEvent.findMany({where:{bookingId:first.id,event:{startsWith:"LIVE_CASH_"}},orderBy:{createdAt:"asc"}});
 assert.deepEqual(events.map(e=>e.event),["LIVE_CASH_SELECTED","LIVE_CASH_COLLECTED","LIVE_CASH_REMITTED"]);
 const [ledger,payout,payment]=await Promise.all([prisma.ledgerEntry.count(),prisma.payout.count(),prisma.paymentEvent.count()]);
 assert.deepEqual([ledger,payout,payment],[0,0,0]);pass("audit history is append-only and creates no electronic ledger credit, provider event or payout");
 // This order traces real handlers and same database without advancing
 // Booking rows by hand. Only devices' GPS and inventory are fixtures.
 const flowOrder=await order("cod-fixture-flow");
 const flowCancel=await order("cod-fixture-flow-cancel");
 const flowRejected=await order("cod-fixture-flow-rejected");
 const merchant=identity(storeId,"VENDOR");
 const flowEnv={...httpEnv,NOWWW_LIVE_COD_GENERALS:[driverUser,oppUser].join(","),NOWWW_LIVE_COD_OPERATORS:ops.userId};
 const flowSvc=liveCashService(prisma,flowEnv);
 const flowCustomer=cashCustomerHandler({...deps,env:flowEnv,service:flowSvc});
 const flowReq=(actor:Identity,bookingId:string,action:string,fields:Record<string,unknown>={},release=true,service=flowSvc)=>
   cashFulfilmentHandler({release,requireTerms:()=>approvedCashTerms(flowEnv,new Date()),identify:async()=>actor,
     limit:async()=>({shared:true,allowed:true,retryAfterSeconds:0}),service})(new Request(origin+"/api/cash-live/fulfilment",{
       method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({bookingId,action,...fields})}));
 async function step(actor:Identity,id:string,action:string,fields:Record<string,unknown>={},status=200){
   const r=await flowReq(actor,id,action,fields);
   assert.equal(r.status,status,action+" "+JSON.stringify(await r.clone().json()));
   return r.json();
 }
 async function begin(id:string){
   const {review}=await (await read(flowCustomer,id)).json();
   assert.equal((await submit({...review,confirmed:true},origin,flowCustomer)).status,200);
   return {reviewId:review.reviewId,packed:true};
 }
 await prisma.driver.updateMany({where:{id:{in:[driver.id,"cod-fixture-other-row"]}},data:{
   status:"ONLINE",currentLat:pickup.lat,currentLng:pickup.lng,locationUpdatedAt:new Date()}});
 const selection=await begin(flowOrder.id);
 assert.equal((await flowReq(merchant,flowOrder.id,"merchant-accept",selection,false)).status,404);
 await step(identity("other-merchant","VENDOR"),flowOrder.id,"merchant-accept",selection,404);
 await step(merchant,flowOrder.id,"merchant-ready",selection,404);
 await step(ops,flowOrder.id,"offer",{driverId:driver.id},404);
 await prisma.product.update({where:{id:prod.id},data:{available:false}});
 await step(merchant,flowOrder.id,"merchant-accept",selection,409);
 await prisma.product.update({where:{id:prod.id},data:{available:true}});
 assert.equal((await step(merchant,flowOrder.id,"merchant-accept",selection)).merchantStatus,"PREPARING");
 await prisma.product.update({where:{id:prod.id},data:{price:13}});
 await step(merchant,flowOrder.id,"merchant-ready",selection,409);
 await prisma.product.update({where:{id:prod.id},data:{price:12.5}});
 assert.equal((await step(merchant,flowOrder.id,"merchant-ready",selection)).merchantStatus,"READY");
 pass("cash fulfilment routes enforce exact merchant, reviewed stock/price and prepare-before-dispatch");

 // Independent order, same General: database has to prevent double assignment.
 const cancelledSelection=await begin(flowCancel.id);
 await step(merchant,flowCancel.id,"merchant-accept",cancelledSelection);
 await step(merchant,flowCancel.id,"merchant-ready",cancelledSelection);
 await step(ops,flowOrder.id,"offer",{driverId:driver.id});
 await step(ops,flowOrder.id,"offer",{driverId:"cod-fixture-other-row"},409);
 await step(stranger,flowOrder.id,"claim",{},404);
 const inFuture=liveCashService(prisma,flowEnv,()=>new Date(Date.now()+601_000));
 assert.equal((await flowReq(general,flowOrder.id,"claim",{},true,inFuture)).status,404);
 await prisma.driver.update({where:{id:driver.id},data:{locationUpdatedAt:new Date(Date.now()-1_000_000)}});
 await step(general,flowOrder.id,"claim",{},409);
 await prisma.driver.update({where:{id:driver.id},data:{locationUpdatedAt:new Date()}});
 await step(ops,flowCancel.id,"offer",{driverId:driver.id});
 const claims=await Promise.all([flowReq(general,flowOrder.id,"claim"),flowReq(general,flowCancel.id,"claim")]);
 assert.deepEqual(claims.map(r=>r.status).sort(),[200,409]);
 const claimed=(await prisma.booking.findMany({where:{id:{in:[flowOrder.id,flowCancel.id]},status:"ASSIGNED"}}))[0];
 assert.ok(claimed);
 assert.equal(claimed.paymentStatus,"UNPAID");
 assert.equal(claimed.dispatchReady,false);
 assert.equal((await step(general,claimed.id,"claim")).reused,true);
 pass("targeted offer, expiry, GPS and concurrent claims prevent double assignment without automatic dispatch");
 await step(identity("another-shopper","USER"),claimed.id,"cancel",{},404);
 assert.equal((await step(buyer,claimed.id,"cancel")).status,"CANCELLED");
 assert.equal((await step(buyer,claimed.id,"cancel")).reused,true);
 assert.equal((await prisma.driver.findUniqueOrThrow({where:{id:driver.id}})).status,"ONLINE");
 await begin(flowRejected.id);
 await step(merchant,flowRejected.id,"merchant-reject",{reason:"STOCK_UNAVAILABLE"});
 await step(general,flowRejected.id,"claim",{},404);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:flowRejected.id}})).paymentStatus,"UNPAID");
 pass("buyer cancellation before pickup unassigns the General; merchant rejection and retries leave cash unpaid");

 const transitId=claimed.id===flowOrder.id?flowCancel.id:flowOrder.id;
 await step(general,transitId,"claim");
 await step(general,transitId,"arrive",{},409);
 await step(general,transitId,"pickup",{pin:"730911"},409);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:transitId}})).otpAttempts,1);
 assert.equal((await step(general,transitId,"pickup",{pin:"730912"})).status,"IN_PROGRESS");
 await step(buyer,transitId,"cancel",{},409);
 await prisma.driver.update({where:{id:driver.id},data:{currentLat:dropoff.lat,currentLng:dropoff.lng,locationUpdatedAt:new Date()}});
 assert.equal((await step(general,transitId,"arrive")).paymentStatus,"UNPAID");
 const transitStaff={requireTerms:()=>approvedCashTerms(flowEnv,new Date()),limit:async()=>({allowed:true,shared:true,retryAfterSeconds:0}),service:flowSvc};
 const lastDrop=cashStaffHandler("collect",{...transitStaff,identify:async()=>general});
 const lastOffice=cashStaffHandler("remit",{...transitStaff,identify:async()=>ops});
 const last=(route:string,body:unknown)=>new Request(origin+route,{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});
 const savedCashReview=await flowSvc.checkoutState(buyer,transitId);
 await prisma.vendor.update({where:{id:vendorId},data:{acceptingOrders:false}});
 assert.deepEqual(await flowSvc.checkoutState(buyer,transitId),savedCashReview);
 assert.equal((await lastDrop(last("/api/drivers/jobs/cash-collect",{bookingId:transitId,amountCents:5065,confirmed:true,pin:"980521"}))).status,200);
 assert.equal((await lastOffice(last("/api/admin/operations/cash-remit",{bookingId:transitId,amountCents:5065,confirmed:true,receiptRef:"CASH-FLOW-HTTP"}))).status,200);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:transitId}})).paymentStatus,"PAID");
 const flowEvents=await prisma.bookingEvent.findMany({where:{bookingId:transitId,event:{startsWith:"LIVE_CASH_"}},orderBy:{createdAt:"asc"}});
 assert.deepEqual(flowEvents.map(e=>e.event),["LIVE_CASH_SELECTED","LIVE_CASH_MERCHANT_ACCEPTED","LIVE_CASH_MERCHANT_READY",
   "LIVE_CASH_OFFERED","LIVE_CASH_ASSIGNED","LIVE_CASH_PICKUP_VERIFIED","LIVE_CASH_ARRIVED","LIVE_CASH_COLLECTED","LIVE_CASH_REMITTED"]);
 assert.equal(await prisma.dispatchOffer.count({where:{bookingId:transitId}}),0);
 assert.deepEqual(await Promise.all([prisma.ledgerEntry.count(),prisma.payout.count(),prisma.paymentEvent.count()]),[0,0,0]);
 pass("same local order moves from checkout through store, General PINs and Ops reconciliation with no electronic payout");
 await prisma.vendor.update({where:{id:vendorId},data:{acceptingOrders:true}});
 // Simulate a real cash quote obtained without any card provider. The only
 // routing double stands in for a road-routing response; networking is blocked.
 const {cashQuoteService}=await import("../lib/cash-live/quote");
 const {cashQuoteHandler}=await import("../lib/cash-live/quote-http");
 const {testTransportMode,transportFare}=await import("../lib/transport");
 for(const name of ["STRIPE_SECRET_KEY","PAYSTACK_SECRET_KEY","OZOW_API_KEY","NOWWW_LIVE_TRANSPORT"])delete process.env[name];
 assert.ok(process.env.DATABASE_URL?.includes("127.0.0.1"));
 assert.throws(()=>testTransportMode(),/not configured|not enabled/);
 await prisma.user.update({where:{id:storeId},data:{address:pickup}});
 await prisma.driver.update({where:{id:driver.id},data:{status:"ONLINE",currentLat:pickup.lat,currentLng:pickup.lng,locationUpdatedAt:new Date()}});
 const family=await prisma.product.create({data:{vendorId,id:"synthetic-family-combo",name:"Test full chicken, chips and rolls",category:"Food",servedHot:true,price:99.99,available:true,priceConfirmed:true}});
 const quoteEnv={...flowEnv,NOWWW_LIVE_COD_MAX_ROAD_KM:"5",NOWWW_LIVE_COD_QUOTE_SECRET:"test-fixture-only-cod-secret-long-enough"};
 const regularTerms=JSON.parse(quoteEnv.NOWWW_LIVE_COD_TERMS);
 quoteEnv.NOWWW_LIVE_COD_TERMS=JSON.stringify({...regularTerms,orderCapCents:15000,fixedDeliveryCents:3500});
 const road={distanceKm:2.1,durationMin:7,geometry:{type:"LineString" as const,coordinates:[[pickup.lng,pickup.lat],[dropoff.lng,dropoff.lat]] as [number,number][]}};
 let routing=0;
 const opts={env:quoteEnv,release:true,route:async()=>{routing++;return road;},fee:()=>{throw Error("Fixed fee must not invoke distance tariff");}};
 const quoteSvc=cashQuoteService(prisma,opts);
 const quoteDeps={env:quoteEnv,release:true,identify:async()=>buyer,limit:async()=>({allowed:true,shared:true,retryAfterSeconds:0}),service:quoteSvc};
 const call=(body:unknown,extra:Partial<typeof quoteDeps>={},from=origin)=>cashQuoteHandler({...quoteDeps,...extra})(new Request(origin+"/api/checkout/cash-live/quote",{
  method:"POST",headers:{origin:from,"content-type":"application/json"},body:JSON.stringify(body)}));
 const basketRequest={action:"quote",items:[{productId:family.id,quantity:1}],destination:dropoff};
 assert.equal((await call(basketRequest,{release:false})).status,404);
 assert.equal((await call(basketRequest,{},"https://outside.example")).status,403);
 assert.equal((await call(basketRequest,{identify:async()=>identity("not-in-cohort","USER")})).status,404);
 assert.equal((await call(basketRequest,{limit:async()=>({allowed:true,shared:false,retryAfterSeconds:0})})).status,503);
 assert.equal(routing,0);
 const uncountedFamily=await call(basketRequest);
 assert.equal(uncountedFamily.status,409);
 assert.match((await uncountedFamily.json()).error,/Stock is not confirmed/);
 await prisma.$executeRaw`UPDATE "Product" SET "stockRemaining"=1 WHERE id=${family.id}`;
 const shortStock=await call({...basketRequest,items:[{productId:family.id,quantity:2}]});
 assert.equal(shortStock.status,409);
 assert.match((await shortStock.json()).error,/Stock is not confirmed/);
 assert.equal(routing,0);
 const withTariff=cashQuoteService(prisma,{...opts,env:{...quoteEnv,NOWWW_LIVE_COD_TERMS:JSON.stringify({...regularTerms,orderCapCents:15000})},route:async()=>road,fee:r=>transportFare(r,"go","DELIVERY")});
 const fareResponse=await call(basketRequest,{service:withTariff,env:{...quoteEnv,NOWWW_LIVE_COD_TERMS:JSON.stringify({...regularTerms,orderCapCents:15000})}});
 assert.equal(fareResponse.status,200);
 const fareBody=await fareResponse.json();
 assert.equal(fareBody.quote.deliveryCents,transportFare(road,"go","DELIVERY"));
 assert.equal(fareBody.quote.totalCents,9999+fareBody.quote.deliveryCents);
 const noRoute=cashQuoteService(prisma,{...opts,route:async()=>{throw Error("fixture routing down");}});
 assert.equal((await call(basketRequest,{service:noRoute})).status,409);
 const offZone=cashQuoteService(prisma,{...opts,route:async()=>({...road,distanceKm:7})});
 assert.equal((await call(basketRequest,{service:offZone})).status,409);
 const wrongEndpoint=cashQuoteService(prisma,{...opts,route:async()=>({...road,geometry:{type:"LineString",coordinates:[[pickup.lng,pickup.lat],[pickup.lng,pickup.lat]]}})});
 assert.equal((await call(basketRequest,{service:wrongEndpoint})).status,409);
 const qr=await call(basketRequest);assert.equal(qr.status,200,JSON.stringify(await qr.clone().json()));
 const quoted=await qr.json();assert.equal(quoted.quote.totalCents,13499);assert.equal(quoted.quote.deliveryCents,3500);
 assert.equal((await prisma.booking.findMany({select:{id:true}})).filter(b=>b.id.startsWith("cod_")).length,0);
 pass("cash quote is independent of card setup, requires a staffed eligible lane and road route, and does not create an order");
 const qConfirm={action:"confirm",token:quoted.token,totalCents:13499,confirmed:true};
 const beforePause=routing;
 await prisma.vendor.update({where:{id:vendorId},data:{acceptingOrders:false}});
 try {
   for (const request of [basketRequest,qConfirm]) {
     const stopped=await call(request);
     assert.equal(stopped.status,409);
     assert.match((await stopped.json()).error,/not accepting cash deliveries/);
   }
   assert.equal(routing,beforePause);
   assert.equal((await prisma.booking.findMany({select:{id:true}})).filter(b=>b.id.startsWith("cod_")).length,0);
   assert.equal(await prisma.inventoryReservation.count({where:{productId:family.id}}),0);
 } finally { await prisma.vendor.update({where:{id:vendorId},data:{acceptingOrders:true}}); }
 pass("pause blocks quotes and prior confirmations before order or inventory reservation");

 assert.equal((await call({...qConfirm,totalCents:13498})).status,409);
 assert.equal((await call({...qConfirm,confirmed:false})).status,400);
 assert.equal((await call({...qConfirm,token:"A"+quoted.token.slice(1)})).status,409);
 await prisma.$executeRaw`UPDATE "Product" SET "stockRemaining"=0 WHERE id=${family.id}`;
 const stockLost=await call(qConfirm);
 assert.equal(stockLost.status,409);
 assert.match((await stockLost.json()).error,/Stock is not confirmed/);
 await prisma.$executeRaw`UPDATE "Product" SET "stockRemaining"=1 WHERE id=${family.id}`;
 pass("cash quote and confirmation refuse unknown, insufficient, or changed shelf counts");
 const expiredQuote=cashQuoteService(prisma,{...opts,clock:()=>new Date(Date.now()+301000)});
 assert.equal((await call(qConfirm,{service:expiredQuote})).status,409);
 await prisma.product.update({where:{id:family.id},data:{priceConfirmed:false}});
 assert.equal((await call(qConfirm)).status,409);
 await prisma.product.update({where:{id:family.id},data:{priceConfirmed:true}});
 await prisma.user.update({where:{id:storeId},data:{address:{...pickup,address:"Changed verified pickup"}}});
 assert.equal((await call(qConfirm)).status,409);
 await prisma.user.update({where:{id:storeId},data:{address:pickup}});
 assert.equal((await prisma.booking.findMany({select:{id:true}})).filter(b=>b.id.startsWith("cod_")).length,0);
 const revisedFeeEnv={...quoteEnv,NOWWW_LIVE_COD_TERMS:JSON.stringify({...regularTerms,orderCapCents:15000,fixedDeliveryCents:3600})};
 assert.equal((await call(qConfirm,{env:revisedFeeEnv,service:cashQuoteService(prisma,{...opts,env:revisedFeeEnv})})).status,409);
 const badTerms={...quoteEnv,NOWWW_LIVE_COD_TERMS:JSON.stringify({...regularTerms,orderCapCents:15000,fixedDeliveryCents:"3500"})};
 assert.throws(()=>approvedCashTerms(badTerms,new Date()),{code:"TERMS"});
 const linkNoahBrowser=process.env.NOWWW_LINKED_NOAH_CASH_BROWSER==="1";
 let confirmedQuotes;
 if(linkNoahBrowser){
   const {verifyNoahToCashBrowser}=await import("./verify-noah-to-cash-linked-browser.mjs");
   const linked=await verifyNoahToCashBrowser({
     product:{id:family.id,name:family.name,vendorId,merchant:"Synthetic authorized outlet",category:family.category,
       priceConfirmed:family.priceConfirmed,proposalOnly:false,servedHot:family.servedHot,priceCents:9999},
     dropoff,
     callCash:(body:unknown)=>call(body),
     assertNoCashOrder:async()=>{
       const existing=await prisma.booking.findMany({select:{id:true}});
       assert.equal(existing.filter(({id})=>id.startsWith("cod_")).length,0);
     },
   });
   assert.ok(linked, "Expected a completed browser cash confirmation");
   const repeated=await call(linked.request);
   assert.equal(repeated.status,200);
   confirmedQuotes=[linked.body,await repeated.json()];
   assert.equal(confirmedQuotes[0].bookingId,confirmedQuotes[1].bookingId);
   pass("Noah browser handed its budget into the actual cash quote and explicit confirmation minted the continued order");
 }else{
   const confirmQuotes=await Promise.all([call(qConfirm),call(qConfirm)]);
   assert.ok(confirmQuotes.every(r=>r.status===200),JSON.stringify(await Promise.all(confirmQuotes.map(r=>r.clone().json()))));
   confirmedQuotes=await Promise.all(confirmQuotes.map(r=>r.json()));
 }
 assert.equal(confirmedQuotes.filter(c=>c.reused).length,1);
 const cq=confirmedQuotes[0];
 const cashBooking=await prisma.booking.findUniqueOrThrow({where:{id:cq.bookingId},include:{orderLines:true,events:true}});
 assert.equal(cashBooking.paymentStatus,"UNPAID");assert.equal(cashBooking.paymentProvider,LIVE_CASH_PROVIDER);
 assert.equal(cashBooking.dispatchReady,false);assert.equal(cashBooking.orderLines.length,1);assert.equal(cashBooking.events.length,1);
 assert.equal(routing,linkNoahBrowser?2:1);
 await assert.rejects(createStripeCheckout(cq.bookingId),/uses cash/);
 assert.equal(await prisma.paymentEvent.count(),0);
 pass("cash-only confirm refuses changed inputs and atomically records one unpaid order; online rail cannot take it");
 // Continue that same newly quoted order using the previously wired merchant,
 // General and Ops handlers, with fixture GPS only and the minted PINs.
 const {staffReadHandler}=await import("../lib/cash-live/staff-view-http");
 const {cashStaffView}=await import("../lib/cash-live/staff-view");
 const familySvc=liveCashService(prisma,quoteEnv);
 const readHold=(bookingId:string)=>prisma.$queryRaw<Array<{quantity:number;state:string}>>`
   SELECT quantity,state FROM "InventoryReservation" WHERE "bookingId"=${bookingId}
 `;
 const readCount=async(id:string)=>(await prisma.$queryRaw<Array<{stockRemaining:number}>>`
   SELECT "stockRemaining" FROM "Product" WHERE id=${id}
 `)[0].stockRemaining;
 assert.deepEqual(await readHold(cq.bookingId),[{quantity:1,state:"HELD"}]);
 assert.equal(await readCount(family.id),1);
 const competingBuyer=identity("cod-fixture-second-buyer","USER");
 await prisma.user.create({data:{id:competingBuyer.userId,role:"USER",phone:"fixture:"+competingBuyer.userId,email:competingBuyer.email,name:"Synthetic second shopper",supabaseId:competingBuyer.supabaseId}});
 const competingItem=await prisma.product.create({data:{vendorId,id:"synthetic-last-meal",name:"Synthetic last counted meal",category:"Food",price:99.99,available:true,priceConfirmed:true}});
 await prisma.$executeRaw`UPDATE "Product" SET "stockRemaining"=1 WHERE id=${competingItem.id}`;
 const competingEnv={...quoteEnv,NOWWW_LIVE_COD_CUSTOMERS:buyerId+","+competingBuyer.userId};
 const competingSvc=cashQuoteService(prisma,{...opts,env:competingEnv,route:async()=>road});
 const otherCall=(actor:Identity,body:unknown)=>call(body,{env:competingEnv,service:competingSvc,identify:async()=>actor});
 const competingRequest={...basketRequest,items:[{productId:competingItem.id,quantity:1}]};
 const participants=[buyer,competingBuyer];
 const quotes=await Promise.all(participants.map(actor=>otherCall(actor,competingRequest)));
 assert.ok(quotes.every(r=>r.status===200));
 const proposals=await Promise.all(quotes.map(r=>r.json()));
 const claimBodies=proposals.map(p=>({...qConfirm,token:p.token}));
 const contested=await Promise.all(participants.map((actor,i)=>otherCall(actor,claimBodies[i])));
 assert.deepEqual(contested.map(r=>r.status).sort(),[200,409]);
 const winnerIndex=contested.findIndex(r=>r.status===200);
 const loserIndex=1-winnerIndex;
 const winnerId=(await contested[winnerIndex].json()).bookingId;
 assert.deepEqual(await readHold(winnerId),[{quantity:1,state:"HELD"}]);
 assert.equal(await readCount(competingItem.id),1);
 const repeated=await otherCall(participants[winnerIndex],claimBodies[winnerIndex]);
 assert.equal(repeated.status,200);assert.equal((await repeated.json()).reused,true);
 await prisma.$executeRaw`UPDATE "InventoryReservation" SET "expiresAt"=NOW()-INTERVAL '1 hour' WHERE "bookingId"=${winnerId}`;
 assert.equal((await otherCall(participants[loserIndex],competingRequest)).status,409);
 const competingFlow=liveCashService(prisma,competingEnv);
 const cancel=(actor:Identity,id:string)=>flowReq(actor,id,"cancel",{},true,competingFlow);
 assert.equal((await cancel(participants[winnerIndex],winnerId)).status,200);
 assert.deepEqual(await readHold(winnerId),[{quantity:1,state:"RELEASED"}]);
 const afterCancel=await otherCall(participants[loserIndex],claimBodies[loserIndex]);
 assert.equal(afterCancel.status,200);
 const afterCancelId=(await afterCancel.json()).bookingId;
 assert.deepEqual(await readHold(afterCancelId),[{quantity:1,state:"HELD"}]);
 const afterCancelRow=await prisma.booking.findUniqueOrThrow({where:{id:afterCancelId}});
 const afterCancelReview=(afterCancelRow.aiAgentLog as {liveCash:{review:{reviewId:string}}}).liveCash.review.reviewId;
 assert.equal((await flowReq(merchant,afterCancelId,"merchant-accept",{reviewId:afterCancelReview,packed:true},true,competingFlow)).status,200);
 assert.equal((await cancel(participants[loserIndex],afterCancelId)).status,200);
 assert.deepEqual(await readHold(afterCancelId),[{quantity:1,state:"COMMITTED"}]);
 assert.equal(await readCount(competingItem.id),0);
 pass("two approved shoppers quote the last unit; one holds it, retries reuse it, pre-prep cancellation releases it and post-prep cancellation doesn't restock");


 async function familyStep(actor:Identity,id:string,action:string,fields:Record<string,unknown>={}){
   const r=await flowReq(actor,id,action,fields,true,familySvc);
   assert.equal(r.status,200,action+" "+JSON.stringify(await r.clone().json()));
   return r.json();
 }
 const familyStaff={...transitStaff,requireTerms:()=>approvedCashTerms(quoteEnv,new Date()),service:familySvc};
 const familyDrop=cashStaffHandler("collect",{...familyStaff,identify:async()=>general});
 const familyOffice=cashStaffHandler("remit",{...familyStaff,identify:async()=>ops});
 const view=cashStaffView(prisma,quoteEnv);
 const staffRead=(actor:Identity,release=true,site="same-origin")=>staffReadHandler({env:quoteEnv,release,identity:async()=>actor,view})(
   new Request(origin+"/api/cash-live/staff",{headers:{"sec-fetch-site":site}}));
 assert.equal((await staffRead(merchant,false)).status,404);
 assert.equal((await staffRead(merchant,true,"cross-site")).status,404);
 assert.equal((await staffRead(buyer)).status,404);
 assert.equal((await staffRead(identity("other-merchant","VENDOR"))).status,404);
 assert.equal((await staffRead(identity("other-operator","ADMIN"))).status,404);
 async function queueRow(actor:Identity,id=cq.bookingId){
  const r=await staffRead(actor);
  assert.equal(r.status,200,JSON.stringify(await r.clone().json()));
  assert.equal(r.headers.get("cache-control"),"private, no-store");
  const body=await r.json();
  assert.equal(body.role,actor.role);
  return body.orders.find((row:{id:string})=>row.id===id);
 }
 const merchantCheck=await queueRow(merchant);
 assert.equal(merchantCheck.totalCents,13499);
 assert.deepEqual(merchantCheck.items,[{name:family.name,quantity:1,unitCents:9999}]);
 assert.ok(merchantCheck.actions.includes("merchant-accept"));
 assert.equal(merchantCheck.pickupCode,undefined);
 assert.equal(merchantCheck.dropoffAddress,undefined);
 assert.equal(await queueRow(general),undefined);
 const pickedReview=(cashBooking.aiAgentLog as {liveCash:{review:{reviewId:string}}}).liveCash.review.reviewId;
 // Add one counted unit so the original and expiring-order fixtures can coexist.
 await prisma.$executeRaw`UPDATE "Product" SET "stockRemaining"=2 WHERE id=${family.id}`;
 const staleQuote=await (await call(basketRequest)).json();
 const staleOrder=await (await call({...qConfirm,token:staleQuote.token})).json();
 assert.notEqual(staleOrder.bookingId,cq.bookingId);
 const staleRow=await prisma.booking.findUniqueOrThrow({where:{id:staleOrder.bookingId}});
 const staleLog=staleRow.aiAgentLog as {liveCash:{selectedAt:string;review:{reviewId:string};custody:string}};
 const oldSelectedAt=new Date(Date.now()-600_001).toISOString();
 await prisma.booking.update({where:{id:staleRow.id},data:{aiAgentLog:{...staleLog,liveCash:{...staleLog.liveCash,selectedAt:oldSelectedAt}}}});
 const expiredMerchant=await queueRow(merchant,staleRow.id);
 const expiredOps=await queueRow(ops,staleRow.id);
 assert.equal(expiredMerchant.prePickupIssue,"STORE_ACCEPTANCE_EXPIRED");
 assert.equal(expiredOps.prePickupIssue,expiredMerchant.prePickupIssue);
 assert.equal(expiredMerchant.totalCents,13499);
 assert.equal(expiredMerchant.actions.includes("merchant-accept"),false);
 assert.ok(expiredOps.actions.includes("ops-cancel"));
 assert.equal(await queueRow(general,staleRow.id),undefined);
 assert.equal(cashPrepickupIssue({
   status:staleRow.status,paymentStatus:staleRow.paymentStatus,merchantStatus:staleRow.merchantStatus,
   custody:staleLog.liveCash.custody,selectedAt:oldSelectedAt,merchantAcceptedAt:null,merchantReadyAt:null,now:Date.now(),
 }),expiredOps.prePickupIssue);
 assert.equal((await flowReq(merchant,staleRow.id,"merchant-accept",{reviewId:staleLog.liveCash.review.reviewId,packed:true},true,familySvc)).status,409);
 assert.equal((await flowReq(ops,staleRow.id,"ops-cancel",{confirmed:false},true,familySvc)).status,400);
 await familyStep(ops,staleRow.id,"ops-cancel",{confirmed:true});
 assert.deepEqual(await readHold(staleRow.id),[{quantity:1,state:"RELEASED"}]);
 const staleClosed=await prisma.booking.findUniqueOrThrow({where:{id:staleRow.id}});
 assert.equal(staleClosed.status,"CANCELLED");assert.equal(staleClosed.paymentStatus,"UNPAID");assert.equal(staleClosed.otpCode,null);
 assert.equal(staleClosed.totalCents,13499);
 pass("expired exact R134.99 FreshStop test: shared status, no merchant acceptance or General offer, Ops closes unpaid");

 await familyStep(merchant,cq.bookingId,"merchant-accept",{reviewId:pickedReview,packed:true});
 await familyStep(merchant,cq.bookingId,"merchant-ready",{reviewId:pickedReview,packed:true});
 const offerReady=await queueRow(ops);
 assert.ok(offerReady.actions.includes("offer"));
 assert.ok(offerReady.eligibleGeneralIds.includes(driver.id));
 assert.equal(offerReady.items,undefined);
 await familyStep(ops,cq.bookingId,"offer",{driverId:driver.id});
 const visibleOffer=await queueRow(general);
 assert.deepEqual(visibleOffer.actions,["claim"]);
 assert.equal(visibleOffer.totalCents,null);
 assert.equal(visibleOffer.dropoffAddress,undefined);
 assert.equal(visibleOffer.pickupCode,undefined);
 assert.equal(visibleOffer.tripKm,2.1);
 assert.equal(await queueRow(stranger),undefined);
 pass("cash staff views hide orders without the exact role and expose no address, amount or PIN on an unaccepted General offer");
 await familyStep(general,cq.bookingId,"claim");
 const merchantPickup=await queueRow(merchant);
 assert.equal(merchantPickup.pickupCode,cashBooking.pickupCode);
 assert.equal(merchantPickup.otpCode,undefined);
 const assignedView=await queueRow(general);
 assert.equal(assignedView.dropoffAddress,dropoff.address);
 assert.equal(assignedView.totalCents,13499);
 assert.equal(assignedView.pickupCode,undefined);
 assert.equal(assignedView.otpCode,undefined);
 assert.ok(assignedView.actions.includes("pickup"));
 assert.equal(await queueRow(stranger),undefined);
 await familyStep(general,cq.bookingId,"pickup",{pin:cashBooking.pickupCode});
 await familyStep(general,cq.bookingId,"pickup",{pin:cashBooking.pickupCode});
 assert.deepEqual(await readHold(cq.bookingId),[{quantity:1,state:"COMMITTED"}]);
 assert.equal(await readCount(family.id),1);
 pass("verified pickup commits the hold and consumes counted stock exactly once");

 await prisma.driver.update({where:{id:driver.id},data:{currentLat:dropoff.lat,currentLng:dropoff.lng,locationUpdatedAt:new Date()}});
 await familyStep(general,cq.bookingId,"arrive");
 assert.equal((await queueRow(merchant)).pickupCode,undefined);
 assert.deepEqual((await queueRow(general)).actions,["collect"]);
 assert.notEqual((await familyDrop(last("/api/drivers/jobs/cash-collect",{bookingId:cq.bookingId,amountCents:13498,confirmed:true,pin:cashBooking.otpCode}))).status,200);
 assert.equal((await familyDrop(last("/api/drivers/jobs/cash-collect",{bookingId:cq.bookingId,amountCents:13499,confirmed:true,pin:cashBooking.otpCode}))).status,200);
 const dueToOps=await queueRow(ops);
 assert.equal(dueToOps.totalCents,13499);
 assert.equal(dueToOps.custody,"WITH_GENERAL");
 assert.deepEqual(dueToOps.actions,["remit"]);
 assert.equal(dueToOps.pickupCode,undefined);
 assert.equal(dueToOps.dropoffAddress,undefined);
 assert.notEqual((await familyOffice(last("/api/admin/operations/cash-remit",{bookingId:cq.bookingId,amountCents:13498,confirmed:true,receiptRef:"CASH-QUOTE-HTTP"}))).status,200);
 assert.equal((await familyOffice(last("/api/admin/operations/cash-remit",{bookingId:cq.bookingId,amountCents:13499,confirmed:true,receiptRef:"CASH-QUOTE-HTTP"}))).status,200);
 assert.equal(await queueRow(ops),undefined);
 pass("staff queues follow fulfilment and cash custody without exposing pickup/customer PINs beyond the precise role and stage");
 const landed=await prisma.booking.findUniqueOrThrow({where:{id:cq.bookingId}});
 assert.equal(landed.paymentStatus,"PAID");
 assert.deepEqual(await Promise.all([prisma.ledgerEntry.count(),prisma.payout.count(),prisma.paymentEvent.count()]),[0,0,0]);
 pass("same independently quoted order reaches merchant, General and Ops reconciliation without an electronic provider");

 const {GET:downloadReceipt}=await import("../app/api/bookings/[id]/receipt/route");
 const receiptKeys=["NODE_ENV","VERCEL_ENV","ENTERPRISE_DEMO","NEXT_PUBLIC_SUPABASE_URL","NEXT_PUBLIC_SUPABASE_ANON_KEY","NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] as const;
 const savedEnv=receiptKeys.map(key=>[key,process.env[key]] as const);
 try {
   for(const key of receiptKeys) delete process.env[key];
   Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true"});
   const readReceipt=(actor?:string)=>downloadReceipt(new Request("http://127.0.0.1/api/bookings/"+cq.bookingId+"/receipt",{
      headers:actor?{"x-nowww-user-id":actor}:undefined}),{params:Promise.resolve({id:cq.bookingId})});
   assert.equal((await readReceipt()).status,401);
   assert.equal((await readReceipt(storeId)).status,404);
   const receipt=await readReceipt(buyerId);
   assert.equal(receipt.status,200,await receipt.clone().text());
   assert.equal(receipt.headers.get("cache-control"),"private, no-store");
   const body=await receipt.text();
   for(const expected of ["Items: ZAR 99.99","Delivery: ZAR 35.00","Order total: ZAR 134.99","Cash received: ZAR 134.99"])assert.ok(body.includes(expected));
   assert.ok(!body.includes("Amount charged"));
   const event=await prisma.bookingEvent.findFirstOrThrow({where:{bookingId:cq.bookingId,event:"LIVE_CASH_COLLECTED"}});
   await prisma.bookingEvent.update({where:{id:event.id},data:{metadata:{...(event.metadata as object),amountCents:13498}}});
   assert.equal((await readReceipt(buyerId)).status,409);
   await prisma.bookingEvent.update({where:{id:event.id},data:{metadata:event.metadata!}});
 } finally { for(const [key,value] of savedEnv) if(value===undefined)delete process.env[key];else Object.assign(process.env,{[key]:value}); }
 pass("R134.99 across signed quote, merchant and General queues, cash custody, Ops and receipt; rejects a mismatched receipt amount");
 const {cashRecoveryHandler}=await import("../lib/cash-live/recovery-http");
 const recoveryEnv={...quoteEnv,NOWWW_LIVE_COD_ENABLED:"false",NOWWW_LIVE_COD_RECOVERY_ENABLED:"true",
   NOWWW_LIVE_COD_RECOVERY_OUTLETS:vendorId,NOWWW_LIVE_COD_TERMS:""};
 const allowRecovery={shared:true,allowed:true,retryAfterSeconds:0};
 const recoverySvc=liveCashService(prisma,recoveryEnv);
 const recoveryRead=cashStaffView(prisma,recoveryEnv);
 const recoveryQueue=async(actor:Identity)=>{
  const r=await staffReadHandler({env:recoveryEnv,release:true,identity:async()=>actor,view:recoveryRead})(
    new Request(origin+"/api/cash-live/staff"));
  assert.equal(r.status,200);
  return (await r.json()).orders as {id:string;actions:string[];returnState?:string;dropoffAddress?:string;offerExpiresAt?:string}[];
 };
 async function recoverThrough(actor:Identity,id:string,action:string,fields:Record<string,unknown>={},release=true,source=recoveryEnv) {
  return cashRecoveryHandler({env:source,release,identify:async()=>actor,limit:async()=>allowRecovery,
   service:liveCashService(prisma,source)})(new Request(origin+"/api/cash-live/recovery",{
     method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({action,bookingId:id,confirmed:true,...fields})}));
 }
 // Route a verified basket as usual, then stop accepting new cash orders.
 const returnOrder=await order("cod-fixture-return-job");
 await prisma.driver.update({where:{id:driver.id},data:{status:"ONLINE",currentLat:pickup.lat,currentLng:pickup.lng,locationUpdatedAt:new Date()}});
 const returnSelection=await begin(returnOrder.id);
 await step(merchant,returnOrder.id,"merchant-accept",returnSelection);
 await step(merchant,returnOrder.id,"merchant-ready",returnSelection);
 await step(ops,returnOrder.id,"offer",{driverId:driver.id});
 await step(general,returnOrder.id,"claim");
 await step(general,returnOrder.id,"pickup",{pin:"730912"});
 await prisma.driver.update({where:{id:driver.id},data:{currentLat:dropoff.lat,currentLng:dropoff.lng,locationUpdatedAt:new Date()}});
 await step(general,returnOrder.id,"arrive");
 const readyToReturn=(await recoveryQueue(general)).find(o=>o.id===returnOrder.id);
 assert.deepEqual(readyToReturn?.actions,["report-handover-count","request-return"]);
 assert.equal(readyToReturn?.dropoffAddress,undefined);
 assert.equal((await read(cashCustomerHandler({...deps,env:recoveryEnv}),returnOrder.id)).status,404);
 const reason={reason:"CUSTOMER_UNAVAILABLE"};
 assert.equal((await recoverThrough(general,returnOrder.id,"request-return",reason,false)).status,404);
 assert.equal((await recoverThrough(general,returnOrder.id,"request-return",reason,true,{...recoveryEnv,VERCEL_ENV:"preview"})).status,404);
 assert.equal((await recoverThrough(general,returnOrder.id,"request-return",reason,true,{...recoveryEnv,NOWWW_LIVE_COD_RECOVERY_OUTLETS:"other-store"})).status,404);
 assert.equal((await recoverThrough(stranger,returnOrder.id,"request-return",reason)).status,404);
 assert.equal((await recoverThrough(ops,returnOrder.id,"close-return")).status,409);
 const requests=await Promise.all([recoverThrough(general,returnOrder.id,"request-return",reason),recoverThrough(general,returnOrder.id,"request-return",reason)]);
 assert.ok(requests.every(r=>r.status===200),JSON.stringify(await Promise.all(requests.map(r=>r.clone().json()))));
 assert.equal((await Promise.all(requests.map(r=>r.json()))).filter(r=>r.reused).length,1);
 const stopped=(await recoveryQueue(general)).find(o=>o.id===returnOrder.id);
 assert.equal(stopped?.returnState,"REQUESTED");assert.deepEqual(stopped?.actions,[]);
 await denied("EXCEPTION",flowSvc.collect(general,returnOrder.id,{confirmed:true,pin:"980521",amountCents:5065}));
 await denied("DISABLED",recoverySvc.collect(general,returnOrder.id,{confirmed:true,pin:"980521",amountCents:5065}));
 assert.equal((await recoverThrough(merchant,returnOrder.id,"receive-return")).status,409);
 assert.equal((await prisma.driver.findUniqueOrThrow({where:{id:driver.id}})).status,"BUSY");
 pass("paused checkout exposes only existing recovery; assigned General's return locks out collection, wrong outlets and early closure");
 await prisma.driver.update({where:{id:driver.id},data:{currentLat:pickup.lat,currentLng:pickup.lng,locationUpdatedAt:new Date()}});
 assert.equal((await recoverThrough(identity("wrong-merchant","VENDOR"),returnOrder.id,"receive-return")).status,404);
 assert.equal((await recoverThrough(merchant,returnOrder.id,"receive-return")).status,200);
 const received=(await recoveryQueue(ops)).find(o=>o.id===returnOrder.id);
 assert.deepEqual(received?.actions,["close-return"]);assert.equal(received?.returnState,"RECEIVED");
 assert.equal((await recoverThrough(identity("wrong-operator","ADMIN"),returnOrder.id,"close-return")).status,404);
 assert.equal((await recoverThrough(ops,returnOrder.id,"close-return")).status,200);
 assert.equal((await (await recoverThrough(ops,returnOrder.id,"close-return")).json()).reused,true);
 const returnFinal=await prisma.booking.findUniqueOrThrow({where:{id:returnOrder.id},include:{events:true}});
 assert.equal(returnFinal.status,"CANCELLED");assert.equal(returnFinal.paymentStatus,"UNPAID");assert.equal(returnFinal.paidAt,null);
 assert.equal(returnFinal.otpCode,null);
 assert.deepEqual(Object.fromEntries(returnFinal.events.filter(e=>e.event.startsWith("LIVE_CASH_RETURN_"))
   .map(e=>[e.event,[e.previousState,e.nextState,e.actorType]])),{
     LIVE_CASH_RETURN_REQUESTED:["ARRIVED","REQUESTED","DRIVER"],
     LIVE_CASH_RETURN_RECEIVED:["REQUESTED","RECEIVED","MERCHANT"],
     LIVE_CASH_RETURN_CLOSED:["RECEIVED","CLOSED","OPERATOR"],
   });
 assert.equal((await prisma.driver.findUniqueOrThrow({where:{id:driver.id}})).status,"ONLINE");
 pass("merchant confirms physical return at the store and a separate Ops actor closes it once without claiming a refund");

 // An earlier synthetic order really had cash recorded but was not remitted.
 // Historical custody stays visible and reconcilable with old terms absent.
 const beforeRemittance=(await recoveryQueue(ops)).find(o=>o.id===second.id);
 assert.deepEqual(beforeRemittance?.actions,["remit","report-remittance-count"]);
 const later=liveCashService(prisma,recoveryEnv,()=>new Date(Date.now()+172800000));
 await denied("DISABLED",later.remit(ops,second.id,{confirmed:true,amountCents:5065,receiptRef:"SECOND-RECEIPT"}));
 await denied("ROLE",later.remit(identity("wrong-operator","ADMIN"),second.id,{confirmed:true,amountCents:5065,receiptRef:"SECOND-RECEIPT"},true));
 await denied("REMIT",later.remit(ops,second.id,{confirmed:true,amountCents:5064,receiptRef:"SECOND-RECEIPT"},true));
 const historical=cashStaffHandler("remit",{requireTerms:()=>undefined,identify:async()=>ops,limit:async()=>allowRecovery,
   service:{...later,remit:(a,id,data)=>later.remit(a,id,data,true)}});
 const remittanceRequest={bookingId:second.id,amountCents:5065,confirmed:true,receiptRef:"SECOND-RECEIPT"};
 assert.equal((await historical(last("/api/admin/operations/cash-remit",remittanceRequest))).status,200);
 assert.equal((await (await historical(last("/api/admin/operations/cash-remit",remittanceRequest))).json()).reused,true);
 assert.equal((await recoveryQueue(ops)).some(o=>o.id===second.id),false);
 assert.deepEqual(await Promise.all([prisma.ledgerEntry.count(),prisma.payout.count(),prisma.paymentEvent.count()]),[0,0,0]);
 pass("prior cash is reconciled exactly once using its original collection evidence after intake closes and terms expire");
 // The exceptions lane uses the same cash booking records. Neither an
 // incorrect doorstep count nor a custody short count becomes a refund.
 const {cashExceptionHandler}=await import("../lib/cash-live/exception-http");
 const ops2=identity("cod-fixture-ops-independent","ADMIN");
 await prisma.user.create({data:{id:ops2.userId,supabaseId:ops2.supabaseId,email:ops2.email,phone:"fixture:"+ops2.userId,name:"Synthetic independent Ops",role:"ADMIN"}});
 const exceptionEnv={...recoveryEnv,NOWWW_LIVE_COD_OPERATORS:[ops.userId,ops2.userId].join(","),NOWWW_LIVE_COD_MANUAL_REFUND_ENABLED:"true"};
 const exceptionSvc=liveCashService(prisma,exceptionEnv);
 const exceptionPosts=(who:Identity,id:string,action:string,fields:Record<string,unknown>={},release=true,source=exceptionEnv)=>
   cashExceptionHandler({env:source,release,identify:async()=>who,limit:async()=>allowRecovery,service:liveCashService(prisma,source)})(
   last("/api/cash-live/exception",{bookingId:id,action,confirmed:true,...fields}));
 async function exceptionStep(who:Identity,id:string,action:string,fields:Record<string,unknown>={},status=200){
   const r=await exceptionPosts(who,id,action,fields);
   assert.equal(r.status,status,action+" "+JSON.stringify(await r.clone().json()));
   return r.json();
 }
 async function routeToDoor(id:string){
   await prisma.driver.update({where:{id:driver.id},data:{status:"ONLINE",currentLat:pickup.lat,currentLng:pickup.lng,locationUpdatedAt:new Date()}});
   await order(id);const approved=await begin(id);
   await step(merchant,id,"merchant-accept",approved);
   await step(merchant,id,"merchant-ready",approved);
   await step(ops,id,"offer",{driverId:driver.id});
   await step(general,id,"claim");
   await step(general,id,"pickup",{pin:"730912"});
   await prisma.driver.update({where:{id:driver.id},data:{currentLat:dropoff.lat,currentLng:dropoff.lng,locationUpdatedAt:new Date()}});
   await step(general,id,"arrive");
 }

 const exactQuote=await (await call(basketRequest)).json();
 const shortOrder=await (await call({...qConfirm,token:exactQuote.token})).json();
 const shortId=shortOrder.bookingId;
 const shortBooking=await prisma.booking.findUniqueOrThrow({where:{id:shortId}});
 const shortLog=shortBooking.aiAgentLog as {liveCash:{review:{reviewId:string}}};
 assert.equal(shortBooking.totalCents,13499);
 await prisma.driver.update({where:{id:driver.id},data:{status:"ONLINE",currentLat:pickup.lat,currentLng:pickup.lng,locationUpdatedAt:new Date()}});
 const approvedShort={reviewId:shortLog.liveCash.review.reviewId,packed:true};
 await familyStep(merchant,shortId,"merchant-accept",approvedShort);
 await familyStep(merchant,shortId,"merchant-ready",approvedShort);
 await familyStep(ops,shortId,"offer",{driverId:driver.id});
 await familyStep(general,shortId,"claim");
 await familyStep(general,shortId,"pickup",{pin:shortBooking.pickupCode});
 await prisma.driver.update({where:{id:driver.id},data:{currentLat:dropoff.lat,currentLng:dropoff.lng,locationUpdatedAt:new Date()}});
 await familyStep(general,shortId,"arrive");
 await exceptionStep(general,shortId,"report-handover-count",{countedCents:13000});
 const holdRead=cashStaffView(prisma,exceptionEnv);
 const generalHold=(await holdRead(general)).orders.find(o=>o.id===shortId);
 const opsHold=(await holdRead(ops)).orders.find(o=>o.id===shortId);
 const merchantHold=(await holdRead(merchant)).orders.find(o=>o.id===shortId);
 assert.equal(generalHold?.exceptionState,"HANDOVER_REVIEW");
 assert.equal(opsHold?.exceptionCountedCents,13000);assert.equal(merchantHold?.exceptionCountedCents,undefined);
 assert.equal(generalHold?.actions.includes("collect"),false);
 assert.notEqual((await familyDrop(last("/api/drivers/jobs/cash-collect",{
   bookingId:shortId,amountCents:13499,confirmed:true,pin:shortBooking.otpCode}))).status,200);
 await exceptionStep(ops,shortId,"confirm-tender-returned",{amountCents:13000,receiptRef:"FAMILY-TENDER-RETURN"});
 await recoverThrough(general,shortId,"request-return",reason);
 await prisma.driver.update({where:{id:driver.id},data:{currentLat:pickup.lat,currentLng:pickup.lng,locationUpdatedAt:new Date()}});
 assert.equal((await recoverThrough(merchant,shortId,"receive-return")).status,200);
 assert.equal((await recoverThrough(ops,shortId,"close-return")).status,200);
 const shortFinal=await prisma.booking.findUniqueOrThrow({where:{id:shortId},include:{events:true}});
 assert.equal(shortFinal.status,"CANCELLED");assert.equal(shortFinal.paymentStatus,"UNPAID");
 assert.deepEqual(await readHold(shortId),[{quantity:1,state:"COMMITTED"}]);
 assert.equal(await readCount(family.id),0);
 assert.equal((await prisma.product.findUniqueOrThrow({where:{id:family.id}})).available,false);

 assert.equal(shortFinal.events.filter(e=>["LIVE_CASH_COLLECTED","LIVE_CASH_REFUND_RECORDED"].includes(e.event)).length,0);
 pass("exact R134.99 FreshStop test short by R4.99: doorstep hold, scoped count visibility, and closed goods return with zero collection/refund");

 const tender="cod-fixture-discrepancy-tender";
 await routeToDoor(tender);
 assert.equal((await exceptionPosts(general,tender,"report-handover-count",{countedCents:5000},false)).status,404);
 await exceptionStep(stranger,tender,"report-handover-count",{countedCents:5000},404);
 await exceptionStep(general,tender,"report-handover-count",{countedCents:5065},409);
 await exceptionStep(general,tender,"report-handover-count",{countedCents:5000});
 assert.equal((await exceptionStep(general,tender,"report-handover-count",{countedCents:5000})).reused,true);
 await denied("EXCEPTION",flowSvc.collect(general,tender,{amountCents:5065,pin:"980521",confirmed:true}));
 assert.equal((await recoverThrough(general,tender,"request-return",reason)).status,409);
 await exceptionStep(ops,tender,"confirm-tender-returned",{amountCents:4999,receiptRef:"BAD-TENDER"},409);
 await exceptionStep(ops,tender,"confirm-tender-returned",{amountCents:5000,receiptRef:"TENDER-RETURN-01"});
 assert.equal((await recoverThrough(general,tender,"request-return",reason)).status,200);
 await prisma.driver.update({where:{id:driver.id},data:{currentLat:pickup.lat,currentLng:pickup.lng,locationUpdatedAt:new Date()}});
 await recoverThrough(merchant,tender,"receive-return");await recoverThrough(ops,tender,"close-return");
 const tenderFinal=await prisma.booking.findUniqueOrThrow({where:{id:tender}});
 assert.equal(tenderFinal.paymentStatus,"UNPAID");assert.equal(tenderFinal.status,"CANCELLED");
 pass("incorrect doorstep count locks collection until Ops verifies tender returned; returning goods records no payment/refund");

 const counted="cod-fixture-discrepancy-count";
 await routeToDoor(counted);
 assert.ok((await flowSvc.collect(general,counted,{amountCents:5065,pin:"980521",confirmed:true})).ok);
 await exceptionStep(ops,counted,"report-remittance-count",{countedCents:5000});
 await denied("EXCEPTION",exceptionSvc.remit(ops,counted,{amountCents:5065,receiptRef:"REMIT-EXCEPTION-01",confirmed:true},true));
 await exceptionStep(ops,counted,"confirm-remittance-recount",{amountCents:5065,receiptRef:"RECOUNT-01"},409);
 await exceptionStep(ops2,counted,"confirm-remittance-recount",{amountCents:5000,receiptRef:"RECOUNT-01"},409);
 await exceptionStep(ops2,counted,"confirm-remittance-recount",{amountCents:5065,receiptRef:"RECOUNT-01"});
 await denied("REMIT",exceptionSvc.remit(ops,counted,{amountCents:5065,receiptRef:"RECOUNT-01",confirmed:true},true));
 await exceptionSvc.remit(ops,counted,{amountCents:5065,receiptRef:"REMIT-EXCEPTION-01",confirmed:true},true);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:counted}})).paymentStatus,"PAID");
 pass("cash shortage keeps custody open until a different operator verifies exact recount; receipt reuse is refused");

 const refundReason={reason:"WRONG_OR_DAMAGED_GOODS"};
 assert.equal((await exceptionPosts(ops,counted,"request-cash-refund",refundReason,true,{...exceptionEnv,NOWWW_LIVE_COD_MANUAL_REFUND_ENABLED:"false"})).status,404);
 await exceptionStep(ops,counted,"record-cash-refund",{amountCents:5065,receiptRef:"ACTUAL-REFUND-01"},409);
 await exceptionStep(ops,counted,"request-cash-refund",refundReason);
 assert.equal((await prisma.booking.findUniqueOrThrow({where:{id:counted}})).paymentStatus,"PAID");
 await exceptionStep(ops,counted,"record-cash-refund",{amountCents:5065,receiptRef:"ACTUAL-REFUND-01"},409);
 await exceptionStep(ops2,counted,"record-cash-refund",{amountCents:5000,receiptRef:"ACTUAL-REFUND-01"},409);
 await exceptionStep(ops2,counted,"record-cash-refund",{amountCents:5065,receiptRef:"REMIT-EXCEPTION-01"},409);
 const refunds=await Promise.all([exceptionStep(ops2,counted,"record-cash-refund",{amountCents:5065,receiptRef:"ACTUAL-REFUND-01"}),
  exceptionStep(ops2,counted,"record-cash-refund",{amountCents:5065,receiptRef:"ACTUAL-REFUND-01"})]);
 assert.equal(refunds.filter(r=>r.reused).length,1);
 const refundFinal=await prisma.booking.findUniqueOrThrow({where:{id:counted},include:{events:true}});
 assert.equal(refundFinal.paymentStatus,"REFUNDED");
 assert.equal(refundFinal.events.filter(e=>e.event==="LIVE_CASH_REFUND_RECORDED").length,1);
 assert.deepEqual(await Promise.all([prisma.ledgerEntry.count(),prisma.payout.count(),prisma.paymentEvent.count()]),[0,0,0]);
 pass("manual full refund changes status only after a different approved operator records unique physical evidence; no online transfer");
 console.log(passed+" real-cash core groups passed on a disposable PostgreSQL database. No live effect.");
} finally {await prisma.$disconnect();}
