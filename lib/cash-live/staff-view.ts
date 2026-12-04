import { cashPrepickupIssue, cashWindow } from "./prepickup-window";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { Identity } from "@/lib/auth/identity";
import { areaOf } from "@/lib/driver-view";
import { freshLocation } from "@/lib/dispatch";
import { pilotConfig } from "@/lib/pilot-config";
import { haversineKm } from "@/lib/ride/geo";
import { validPlace } from "@/lib/transport";
import {cashRecoveryAllowed,cashRecoveryOutlets} from "./release";
import { approvedCashTerms, storedCashTerms, type ApprovedCashTerms, LIVE_CASH_PROVIDER, cashFail } from "./policy";

const active = ["ASSIGNED","IN_PROGRESS","ARRIVED"] as const;
const map=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const allowed=(raw:string|undefined)=> {
  const list=(raw??"").split(",").map(id=>id.trim()).filter(Boolean);
  return list.length>0&&list.length<=50&&list.every(id=>/^[A-Za-z0-9_-]{3,96}$/.test(id))?list:[];
};
const present=(val:unknown)=>typeof val==="string"&&val.length>0?val:null;
type Role="VENDOR"|"DRIVER"|"ADMIN";

export function cashStaffView(db:Pick<PrismaClient,"driver"|"booking">,env:Record<string,string|undefined>,clock=()=>new Date()){
  return async function view(actor:Identity) {
    const now=clock();
    const recovery=cashRecoveryAllowed(env,true);
    const outlets=recovery?cashRecoveryOutlets(env):[];
    const refunds=recovery&&env.NOWWW_LIVE_COD_MANUAL_REFUND_ENABLED==="true";
    const refundWindow=new Date(now.getTime()-30*86400000);
    let terms:ApprovedCashTerms|null=null;
    try{terms=approvedCashTerms(env,now);}catch(e){if(!outlets.length)throw e;}
    const operator=allowed(env.NOWWW_LIVE_COD_OPERATORS).includes(actor.userId) && actor.role==="ADMIN";
    const merchant=actor.role==="VENDOR"&&(actor.userId===terms?.merchantOwnerId||outlets.length>0);
    const cohort=allowed(env.NOWWW_LIVE_COD_GENERALS);
    const driver=actor.role==="DRIVER"&&cohort.includes(actor.userId)
      ? await db.driver.findUnique({where:{userId:actor.userId}}) : null;
    if(actor.mode!=="supabase"||!actor.supabaseId||(!merchant&&!operator&&driver?.approvalStatus!=="APPROVED")){
      return cashFail("ROLE","Cash staff queue not found.");
    }
    const role:Role=merchant?"VENDOR":operator?"ADMIN":"DRIVER";
    const where:Prisma.BookingWhereInput={
      vendorId:{in:[...new Set([...(terms?[terms.vendorId]:[]),...outlets])]},paymentProvider:LIVE_CASH_PROVIDER,type:"GROCERY",fulfillment:"delivery",currency:"zar",
      ...(merchant?{vendor:{is:{userId:actor.userId}}}:{}),
      AND:[{aiAgentLog:{path:["testMode"],equals:false}},{aiAgentLog:{path:["source"],equals:"noah-commerce"}}],
      ...(role==="DRIVER"?{OR:[
        {driverId:driver!.id,status:{in:[...active]}},
        {driverId:null,status:"PENDING",merchantStatus:"READY",aiAgentLog:{path:["liveCash","offer","driverId"],equals:driver!.id}},
      ]}: {OR:[
        {status:{in:["PENDING",...active]}},
        ...(role==="ADMIN"?[{status:"COMPLETED" as const,aiAgentLog:{path:["liveCash","custody"],equals:"WITH_GENERAL"}},
          ...(refunds?[{status:"COMPLETED" as const,paymentStatus:"PAID" as const,aiAgentLog:{path:["liveCash","custody"],equals:"REMITTED"},
            OR:[{lifecycleUpdatedAt:{gte:refundWindow}},{aiAgentLog:{path:["liveCash","refundState"],equals:"REQUESTED"}}]}]:[])]:[]),
      ]}),
    };
    const rows=await db.booking.findMany({where,orderBy:{lifecycleUpdatedAt:"desc"},take:60,select:{
      id:true,vendorId:true,driverId:true,status:true,merchantStatus:true,paymentStatus:true,totalCents:true,pickup:true,dropoff:true,pickupCode:true,
      pickupVerified:true,aiAgentLog:true,vendor:{select:{businessName:true,userId:true,approvalStatus:true,proposalOnly:true,pickupVerified:true}},orderLines:{
        select:{nameSnapshot:true,quantity:true,unitCents:true},orderBy:{id:"asc"},take:20},
    }});
    const generals=role==="ADMIN"&&terms ? await db.driver.findMany({
      where:{userId:{in:cohort},status:"ONLINE",approvalStatus:"APPROVED",bookings:{none:{status:{in:[...active]}}},
        user:{role:"DRIVER",supabaseId:{not:null}}},
      orderBy:{id:"asc"},take:50,select:{id:true,user:{select:{name:true}},currentLat:true,currentLng:true,locationAccuracy:true,locationUpdatedAt:true},
    }):[];
    const selectable=new Map(generals.filter(d=>freshLocation(d,now.getTime())).map(d=>[d.id,d]));
    const orders=rows.flatMap(row=>{
      const cash=map(map(row.aiAgentLog).liveCash), review=map(cash.review), offer=map(cash.offer);
      let agreement:ApprovedCashTerms;
      try{agreement=storedCashTerms(cash.terms);}catch{return [];}
      const live=terms&&agreement.vendorId===terms.vendorId&&agreement.revision===terms.revision&&agreement.custody===terms.custody&&
         agreement.merchantOwnerId===terms.merchantOwnerId&&row.vendor?.userId===terms.merchantOwnerId&&
         agreement.goodsCommissionBps===terms.goodsCommissionBps&&agreement.generalDeliveryShareBps===terms.generalDeliveryShareBps&&
         row.vendor?.approvalStatus==="APPROVED"&&!row.vendor.proposalOnly&&row.vendor.pickupVerified;
      const canRecover=row.vendorId===agreement.vendorId&&outlets.includes(agreement.vendorId);
      if(!live&&!canRecover)return [];
      if(merchant&&(row.vendor?.userId!==actor.userId||agreement.merchantOwnerId!==actor.userId))return [];
      if(!Number.isSafeInteger(row.totalCents)||!row.totalCents||row.totalCents<=0||row.totalCents>agreement.orderCapCents||
         review.bookingId!==row.id||review.totalCents!==row.totalCents)return [];
      const custody=present(cash.custody);
      if(!custody||!["NOT_COLLECTED","WITH_GENERAL","REMITTED"].includes(custody))return [];
      const offerExpiresAt=present(offer.expiresAt), expires=Date.parse(offerExpiresAt??"");
      const liveOffer=expires>now.getTime();
      const driverOffer=role==="DRIVER"&&row.driverId===null;
      if(driverOffer&&(!live||!driver||!liveOffer||offer.driverId!==driver.id||
        driver.status!=="ONLINE"||!freshLocation(driver,now.getTime())||!validPlace(row.pickup)||
        haversineKm(row.pickup,{lat:driver.currentLat!,lng:driver.currentLng!})>Math.min(5,pilotConfig().dispatchRadiusKm)))return [];
      const prep=row.status==="PENDING"&&row.paymentStatus==="UNPAID"&&custody==="NOT_COLLECTED";
      const rawReturn=present(cash.returnState);
      const returnState=rawReturn&&["REQUESTED","RECEIVED","CLOSED"].includes(rawReturn)?rawReturn:null;
      const canResume=canRecover&&row.pickupVerified&&["IN_PROGRESS","ARRIVED"].includes(row.status)&&
        row.paymentStatus==="UNPAID"&&custody==="NOT_COLLECTED";
      const exceptionState=present(cash.exceptionState), refundState=present(cash.refundState);
      const pendingCustody=role==="ADMIN"&&canRecover&&row.status==="COMPLETED"&&
        (custody==="WITH_GENERAL"||(refunds&&custody==="REMITTED"&&row.paymentStatus==="PAID"));
      if(!live&&!canResume&&!pendingCustody)return [];
      const prePickupIssue=cashPrepickupIssue({
        status:row.status,paymentStatus:row.paymentStatus,merchantStatus:row.merchantStatus,custody,
        selectedAt:cash.selectedAt,merchantAcceptedAt:cash.merchantAcceptedAt,merchantReadyAt:cash.merchantReadyAt,
        activeOfferUntil:offerExpiresAt,now:now.getTime(),
      });
      const actions:string[]=[];
      const eligibleGeneralIds=role==="ADMIN"&&validPlace(row.pickup)
        ? [...selectable.values()].filter(d=>haversineKm(row.pickup as {lat:number;lng:number},{lat:d.currentLat!,lng:d.currentLng!})<=Math.min(5,pilotConfig().dispatchRadiusKm)).map(d=>d.id)
        : [];
      if(role==="VENDOR"&&prep&&live&&!returnState){
        if(row.merchantStatus==="AWAITING_PAYMENT"&&cashWindow(cash.selectedAt,"selectedAt",now.getTime())==="OPEN")actions.push("merchant-accept");
        if(row.merchantStatus==="PREPARING"&&cashWindow(cash.merchantAcceptedAt,"merchantAcceptedAt",now.getTime())==="OPEN")actions.push("merchant-ready");
        actions.push("merchant-reject");
      }
      if(role==="ADMIN"){
        if(live&&!returnState&&prep&&row.merchantStatus==="READY"&&
          cashWindow(cash.merchantReadyAt,"merchantReadyAt",now.getTime())==="OPEN"&&!liveOffer&&eligibleGeneralIds.length)actions.push("offer");
        if(live&&!returnState&&row.paymentStatus==="UNPAID"&&custody==="NOT_COLLECTED"&&!row.pickupVerified&&["PENDING","ASSIGNED"].includes(row.status))actions.push("ops-cancel");
        if(row.status==="COMPLETED"&&row.paymentStatus==="PAID"&&custody==="WITH_GENERAL"&&(recovery?canRecover:live)){
          if(exceptionState!=="REMITTANCE_REVIEW")actions.push("remit");
          if(canRecover&&!exceptionState)actions.push("report-remittance-count");
          if(canRecover&&exceptionState==="REMITTANCE_REVIEW"&&actor.userId!==cash.exceptionReportedBy)
            actions.push("confirm-remittance-recount");
        }
        if(canRecover&&exceptionState==="HANDOVER_REVIEW")actions.push("confirm-tender-returned");
        if(canRecover&&refunds&&row.status==="COMPLETED"&&row.paymentStatus==="PAID"&&custody==="REMITTED"){
          if(!refundState)actions.push("request-cash-refund");
          if(refundState==="REQUESTED"&&actor.userId!==cash.refundRequestedBy)actions.push("record-cash-refund");
        }
      }
      if(role==="DRIVER"&&live&&!returnState){
        if(driverOffer&&prep)actions.push("claim");
        if(row.driverId===driver?.id&&row.paymentStatus==="UNPAID"&&custody==="NOT_COLLECTED"&&driver.status==="BUSY"){
          if(row.status==="ASSIGNED")actions.push("pickup");
          if(row.status==="IN_PROGRESS"&&row.pickupVerified)actions.push("arrive");
          if(row.status==="ARRIVED"&&row.pickupVerified&&!exceptionState)actions.push("collect");
        }
      }
      if(canResume){
        if(role==="DRIVER"&&row.driverId===driver?.id&&!returnState){
          if(!exceptionState&&row.status==="ARRIVED")actions.push("report-handover-count");
          if(!exceptionState||exceptionState==="TENDER_RETURNED")actions.push("request-return");
        }
        if(role==="VENDOR"&&returnState==="REQUESTED")actions.push("receive-return");
        if(role==="ADMIN"&&returnState==="RECEIVED")actions.push("close-return");
      }
      const assigned=role==="DRIVER"&&!!row.driverId&&row.driverId===driver?.id;
      const store=row.vendor?.businessName;
      const pickupAddress=validPlace(row.pickup)?row.pickup.address:undefined;
      const dropoffAddress=validPlace(row.dropoff)?row.dropoff.address:undefined;
      const route=map(map(row.aiAgentLog).route);
      return [{
        id:row.id,status:row.status,merchantStatus:row.merchantStatus,paymentStatus:row.paymentStatus,
        totalCents:driverOffer?null:row.totalCents,custody,store,actions,
        ...(!driverOffer&&prePickupIssue?{prePickupIssue}:{}),
        ...(returnState?{returnState,returnReason:present(cash.returnReason)}:{}),
        ...((role==="ADMIN"||assigned)&&exceptionState?{exceptionState,
          exceptionCountedCents:typeof cash.exceptionCountedCents==="number"?cash.exceptionCountedCents:undefined}:{}),
        ...(role==="ADMIN"&&refundState?{refundState}:{}),
        ...((role==="ADMIN"||driverOffer)&&liveOffer?{offerExpiresAt}:{}),
        ...(role==="ADMIN"?{eligibleGeneralIds}:{}),
        ...(role==="VENDOR"?{items:row.orderLines.map(l=>({name:l.nameSnapshot,quantity:l.quantity,unitCents:l.unitCents})),
          reviewId:present(review.reviewId),
          ...(live&&row.status==="ASSIGNED"&&!row.pickupVerified ? {pickupCode:row.pickupCode}: {})}:{}),
        ...(assigned?{pickupAddress,...(live&&!returnState?{dropoffAddress}:{})}:{}),
        ...(driverOffer?{pickupAddress,dropoffArea:areaOf(dropoffAddress),tripKm:typeof route.distanceKm==="number"?route.distanceKm:null}:{}),
      }];
    });
    return {role,orders,...(role==="ADMIN"?{generals:[...selectable.values()].map(g=>({id:g.id,label:g.user.name}))}:{})};
  };
}
