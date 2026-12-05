import { NextResponse } from "next/server";
import type { Booking, Prisma } from "@prisma/client";
import { requireCashAccess } from "@/lib/auth/cash-session";
import { CASH_CAP_CENTS, CASH_FRESHSTOP_VENDOR, CASH_REHEARSAL_PROVIDER } from "@/lib/cash-rehearsal";
import { freshLocation } from "@/lib/dispatch";
import { otpMatches } from "@/lib/otp";
import { prisma } from "@/lib/prisma";
import { enforceShared } from "@/lib/rate-limit-store";
import { haversineKm } from "@/lib/ride/geo";
import { validPlace } from "@/lib/transport";
import { only, readJsonObject, requireId, ValidationError } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const eligible = {
  paymentProvider: CASH_REHEARSAL_PROVIDER, vendorId: CASH_FRESHSTOP_VENDOR, type: "GROCERY",
  fulfillment: "delivery", currency: "zar", creditAppliedCents: 0,
  totalCents: {gt: 0, lte: CASH_CAP_CENTS}, dispatchReady: false,
  stripeSessionId: null, stripePaymentIntentId: null, paystackAttempt: {is:null},
  vendor: {is:{approvalStatus:"APPROVED",proposalOnly:false,pickupVerified:true}},
  aiAgentLog: {path:["testMode"],equals:true}
} satisfies Prisma.BookingWhereInput;
const roles = {prepare:"VENDOR",ready:"VENDOR",accept:"DRIVER",pickup:"DRIVER",arrive:"DRIVER",collect:"DRIVER",remit:"ADMIN"} as const;
type Action = keyof typeof roles;
const stageEvents = { prepare:"CASH_REHEARSAL_PREPARING",ready:"CASH_REHEARSAL_READY",accept:"CASH_REHEARSAL_ASSIGNED",
  pickup:"CASH_REHEARSAL_PICKUP",arrive:"CASH_REHEARSAL_ARRIVED",collect:"CASH_REHEARSAL_COLLECTED",remit:"CASH_REHEARSAL_REMITTED" } as const;

function json(body: Record<string, unknown>, status=200) {
  return NextResponse.json(body,{status,headers:{"cache-control":"private, no-store"}});
}
function snapshot(b: Booking) {
  const log = b.aiAgentLog && typeof b.aiAgentLog === "object" && !Array.isArray(b.aiAgentLog) ? b.aiAgentLog : {};
  return {bookingId:b.id,status:b.status,merchantStatus:b.merchantStatus,paymentStatus:b.paymentStatus,
    amountCents:b.totalCents,custody:log.cashRehearsalCustody==="REMITTED"?"REMITTED":log.cashRehearsalCustody==="WITH_GENERAL"?"WITH_GENERAL":"NOT_COLLECTED",testOnly:true};
}

/** The rehearsal panel lists only rows the signed-in role can act on. */
export async function GET(req: Request) {
  const session=await requireCashAccess(req);
  if(session.status!==200)return json({error:session.status===404?"Not found":"Sign in to the approved rehearsal account."},session.status);
  const {actor,scope:cohortOrder}=session.access;
  const role=actor.role;
  if(role!=="VENDOR"&&role!=="DRIVER"&&role!=="ADMIN")return json({error:"Not a rehearsal operating role."},403);
  const d=role==="DRIVER"?await prisma.driver.findUnique({where:{userId:actor.userId}}):null;
  if(role==="DRIVER"&&(!d||d.approvalStatus!=="APPROVED"))return json({testOnly:true,orders:[]});
  const nearby=d&&d.status==="ONLINE"&&freshLocation(d);
  const scope:Prisma.BookingWhereInput=
    role==="VENDOR"?{vendor:{is:{userId:actor.userId}},status:{not:"CANCELLED"}}:
    role==="ADMIN"?{status:"COMPLETED",paymentStatus:"PAID"}:
    {OR:[{driverId:d!.id,status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED","COMPLETED"]}},
      ...(nearby?[{driverId:null,status:"PENDING" as const,merchantStatus:"READY",paymentStatus:"UNPAID" as const}]:[])]};
  const bookings=await prisma.booking.findMany({where:{AND:[eligible,scope,cohortOrder]},orderBy:{lifecycleUpdatedAt:"desc"},take:15});
  const rows=bookings.flatMap(b=>{
    if(d&&b.driverId===null&&(!validPlace(b.pickup)||haversineKm(b.pickup,{lat:d.currentLat!,lng:d.currentLng!})>5))return [];
    const state=snapshot(b);
    let action:Action|null=null;
    if(role==="VENDOR"&&b.status==="PENDING"&&b.paymentStatus==="UNPAID") {
      action=b.merchantStatus==="AWAITING_PAYMENT"?"prepare":b.merchantStatus==="PREPARING"?"ready":null;
    } else if(role==="DRIVER"&&b.paymentStatus==="UNPAID") {
      action=b.status==="PENDING"?"accept":b.status==="ASSIGNED"?"pickup":b.status==="IN_PROGRESS"?"arrive":b.status==="ARRIVED"?"collect":null;
    } else if(role==="ADMIN"&&state.custody==="WITH_GENERAL")action="remit";
    return [{...state,action,...(role==="VENDOR"&&b.merchantStatus==="READY"&&!b.pickupVerified?{pickupPin:b.pickupCode}:{})}];
  });
  return json({testOnly:true,orders:rows});
}

/** Explicit synthetic role workflow. No notifications, online attempts, real cash or payout entries. */
export async function POST(req: Request) {
  const session=await requireCashAccess(req);
  if(session.status!==200)return json({error:session.status===404?"Not found":"Sign in to the approved rehearsal account."},session.status);
  const {actor,scope:cohortOrder,bookingId}=session.access;
  try {
    const body=await readJsonObject(req);
    only(body,["bookingId","action","pin","amountCents","confirmed"]);
    const id=requireId(body,"bookingId","Order");
    if (bookingId && bookingId!==id) return json({error:"Rehearsal order not found."},404);
    if (typeof body.action!=="string" || !Object.hasOwn(roles,body.action)) return json({error:"Choose a cash rehearsal action."},400);
    const action=body.action as Action;
    if (actor.role!==roles[action]) return json({error:"Not allowed for this role."},403);
    const takesAmount=action==="collect"||action==="remit";
    const takesPin=action==="collect"||action==="pickup";
    if (takesAmount && (body.confirmed!==true || typeof body.amountCents!=="number" || !Number.isSafeInteger(body.amountCents) || body.amountCents<=0 || body.amountCents>CASH_CAP_CENTS)) return json({error:"Enter and confirm the exact cash amount."},400);
    if (takesPin && (typeof body.pin!=="string" || !/^\d{6}$/.test(body.pin))) return json({error:"Enter the six-digit handover PIN."},400);
    const limited=await enforceShared(req,"claim",actor.userId,"Too many attempts. Wait and try again."); if(limited)return limited;
    return await prisma.$transaction(async tx=>{
      // Serialize all stages and both money-like events on this booking row.
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${id} AND "paymentProvider"=${CASH_REHEARSAL_PROVIDER} FOR UPDATE`;
      const b=await tx.booking.findFirst({where:{id,AND:[eligible,cohortOrder]},include:{vendor:{select:{userId:true}}}});
      if(!b)return json({error:"Rehearsal order not found."},404);
      if(actor.role==="VENDOR" && b.vendor?.userId!==actor.userId)return json({error:"Rehearsal order not found."},404);
      const d=actor.role==="DRIVER" ? await tx.driver.findUnique({where:{userId:actor.userId}}) : null;
      if(actor.role==="DRIVER" && (!d||d.approvalStatus!=="APPROVED"||(action!=="accept"&&b.driverId!==d.id)))return json({error:"This is not your assigned rehearsal order."},403);
      if(takesAmount && body.amountCents!==b.totalCents)return json({error:"Cash must exactly match this order. Nothing was recorded."},409);
      const previous=snapshot(b);
      const duplicate=(action==="collect"&&b.status==="COMPLETED"&&b.paymentStatus==="PAID"&&previous.custody!=="NOT_COLLECTED")||(action==="remit"&&previous.custody==="REMITTED");
      if(duplicate)return json({...previous,reused:true});
      if(action!=="remit" && (b.paymentStatus!=="UNPAID" || ["COMPLETED","CANCELLED"].includes(b.status)))return json({error:"This rehearsal order is no longer open."},409);
      let data:Prisma.BookingUncheckedUpdateInput={lifecycleUpdatedAt:new Date()};
      const log=b.aiAgentLog && typeof b.aiAgentLog==="object"&&!Array.isArray(b.aiAgentLog)?b.aiAgentLog:{};
      if (action==="prepare"||action==="ready") {
        const expected=action==="prepare"?"AWAITING_PAYMENT":"PREPARING";
        if(b.status!=="PENDING"||b.merchantStatus!==expected)return json({error:"Complete the previous merchant step first."},409);
        data.merchantStatus=action==="prepare"?"PREPARING":"READY";
      } else if (action==="accept"&&d) {
        if(b.status!=="PENDING"||b.merchantStatus!=="READY"||b.driverId||!freshLocation(d)||!validPlace(b.pickup)||haversineKm(b.pickup,{lat:d.currentLat!,lng:d.currentLng!})>5)return json({error:"The store must be ready and you must be nearby."},409);
        const busy=await tx.driver.updateMany({where:{id:d.id,status:"ONLINE",approvalStatus:"APPROVED",locationUpdatedAt:d.locationUpdatedAt,bookings:{none:{status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}}},data:{status:"BUSY"}});
        if(!busy.count)return json({error:"Go online without an active job."},409);
        data.status="ASSIGNED";data.driverId=d.id;
      } else if ((action==="pickup"||action==="arrive"||action==="collect")&&d) {
        const expected=action==="pickup"?"ASSIGNED":action==="arrive"?"IN_PROGRESS":"ARRIVED";
        const point=action==="pickup"?b.pickup:b.dropoff;
        if(b.status!==expected || (action!=="pickup"&&!b.pickupVerified))return json({error:"Complete the previous delivery step first."},409);
        if(!freshLocation(d)||!validPlace(point)||haversineKm(point,{lat:d.currentLat!,lng:d.currentLng!})>.5)return json({error:"A recent location at the handover is required."},409);
        if(takesPin) {
          if(b.otpAttempts>=5)return json({error:"PIN attempts exhausted."},429);
          if(!otpMatches(action==="pickup"?b.pickupCode:b.otpCode,String(body.pin))) {
            await tx.booking.update({where:{id},data:{otpAttempts:{increment:1}}});
            return json({error:"Incorrect PIN. No handover or cash recorded."},400);
          }
        }
        if(action==="pickup"){data.status="IN_PROGRESS";data.pickupVerified=true;data.otpAttempts=0;}
        if(action==="arrive")data.status="ARRIVED";
        if(action==="collect"){
          data={...data,status:"COMPLETED",otpVerified:true,paymentStatus:"PAID",paidAt:new Date(),
             aiAgentLog:{...log,cashRehearsalCustody:"WITH_GENERAL",cashRehearsalCollectedCents:b.totalCents}};
          await tx.driver.update({where:{id:d.id},data:{status:"ONLINE"}});
        }
      } else if (action==="remit") {
        if(b.status!=="COMPLETED"||b.paymentStatus!=="PAID"||previous.custody!=="WITH_GENERAL"||log.cashRehearsalCollectedCents!==b.totalCents)return json({error:"No verified cash collection to reconcile."},409);
        data.aiAgentLog={...log,cashRehearsalCustody:"REMITTED",cashRehearsalRemittedCents:b.totalCents};
      } else return json({error:"Rehearsal action unavailable."},409);
      const changed=await tx.booking.update({where:{id},data});
      await tx.bookingEvent.create({data:{bookingId:id,event:stageEvents[action],actorType:actor.role==="VENDOR"?"MERCHANT":actor.role==="DRIVER"?"DRIVER":"OPERATOR",actorId:actor.userId,previousState:b.status,nextState:changed.status,
        metadata:{testOnly:true,...(takesAmount?{amountCents:b.totalCents,currency:"ZAR"}:{})}}});
      return json({...snapshot(changed),reused:false});
    });
  }catch(e) {
    if(e instanceof ValidationError)return json({error:e.message},400);
    return json({error:"Could not complete the rehearsal action. Refresh the order."},500);
  }
}
