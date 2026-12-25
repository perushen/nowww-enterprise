import {Prisma} from "@prisma/client";
import {prisma} from "@/lib/prisma";
import {requireAdminApi} from "@/lib/auth/admin";
import {jsonOk,jsonError} from "@/lib/api";
import {readRewardLotInventory} from "@/lib/rewards/lot-provenance";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const header={"Cache-Control":"private, no-store"};
/** Owner-specific, read-only inventory. Never expose provider references, raw
 * payment events, customer messages, addresses or historical award detail. */
export async function GET(req:Request){
 const denied=await requireAdminApi(req);
 if(denied){denied.headers.set("Cache-Control",header["Cache-Control"]);return denied;}
 const p=new URL(req.url).searchParams,owner=p.get("ownerId");
 if(!owner||!/^[a-zA-Z0-9_-]{1,160}$/.test(owner)||p.getAll("ownerId").length!==1||[...p.keys()].some(k=>k!=="ownerId")){
  const response=jsonError("Enter one exact customer account ID.",400);response.headers.set("Cache-Control",header["Cache-Control"]);return response;
 }
 try{
  const now=new Date();
  const {rows,referrals}=await prisma.$transaction(async tx=>({
   rows:await readRewardLotInventory(tx,owner,now),
   referrals:await tx.referral.findMany({where:{OR:[{referrerId:owner},{refereeId:owner}],
     riskFlags:{path:["lateRefundReconciliation"],not:Prisma.AnyNull}},
     select:{id:true,referrerId:true,refereeId:true,riskFlags:true},take:101})
  }),{isolationLevel:"RepeatableRead"});
  if(referrals.length>100||referrals.some(r=>r.referrerId!==owner&&r.refereeId!==owner))throw new Error("Referral audit incomplete.");
  const lateRefunds=referrals.flatMap(r=>{
    const value=(r.riskFlags as {lateRefundReconciliation?:{clawedBackCents?:unknown;shortfallCents?:unknown;checkedAt?:unknown}}|null)?.lateRefundReconciliation;
    if(!value||typeof value.clawedBackCents!=="number"||!Number.isSafeInteger(value.clawedBackCents)||value.clawedBackCents<0||
      typeof value.shortfallCents!=="number"||!Number.isSafeInteger(value.shortfallCents)||value.shortfallCents<0||
      typeof value.checkedAt!=="string"||!Number.isFinite(Date.parse(value.checkedAt)))throw new Error("Referral refund audit requires reconciliation.");
    return [{referralId:r.id,clawedBackCents:value.clawedBackCents,shortfallCents:value.shortfallCents,checkedAt:value.checkedAt}];
  });
  const inventory=rows.map(row=>({lotId:row.grant.id,kind:row.grant.kind,recordedCents:row.remainingCents,availableCents:row.availableCents,
    reviewCents:row.reviewCents,reservedCents:row.reservedCents,reviewReservedCents:row.reviewReservedCents,
    reviewReason:row.reviewReason,expiresAt:row.grant.expiresAt}));
  return jsonOk({scope:"operator",readOnly:true,ownerId:owner,checkedAt:now.toISOString(),inventory,lateRefunds},{headers:header});
 }catch{
  const response=jsonError("Credit inventory unavailable. No financial decision was made.",503);response.headers.set("Cache-Control",header["Cache-Control"]);return response;
 }
}
