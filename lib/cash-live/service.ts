import { closeCashStock } from "./inventory";
import { cashWindow } from "./prepickup-window";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { Identity, AppRole } from "@/lib/auth/identity";
import { pilotConfig } from "@/lib/pilot-config";
import { freshLocation } from "@/lib/dispatch";
import { otpMatches } from "@/lib/otp";
import { haversineKm } from "@/lib/ride/geo";
import { validPlace } from "@/lib/transport";
import { cashRecoveryAllowed, cashRecoveryOutlets } from "./release";
import { approvedCashTerms, storedCashTerms, cashReview, cashAllocations, cashFail, verifyCashConsent, LIVE_CASH_PROVIDER, type ApprovedCashTerms, type CashReview, type CashConsent } from "./policy";

type Db = Pick<PrismaClient,"$transaction">;
type Tx = Prisma.TransactionClient;
type JsonMap = Record<string,unknown>;
type Receipt = {
  reviewId:string;bookingId:string;termsRevision:string;
  amountCents:number;driverId:string;custody:"WITH_GENERAL"|"REMITTED";
};
const map = (v:unknown):JsonMap => v&&typeof v==="object"&&!Array.isArray(v)?v as JsonMap:{};
const ref = (s:unknown):s is string=>typeof s==="string"&&/^[A-Za-z0-9_-]{3,130}$/.test(s);

async function lock(tx:Tx,id:string) {
  if(!ref(id))return cashFail("ORDER","Order unavailable.");
  await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${id} FOR UPDATE`;
  const row=await tx.booking.findUnique({where:{id},include:{
    orderLines:true, paystackAttempt:{select:{id:true}},
    vendor:{select:{id:true,userId:true,approvalStatus:true,proposalOnly:true,pickupVerified:true,
      user:{select:{supabaseId:true,role:true}}}},
  }});
  if(!row)return cashFail("ORDER","Order unavailable.");
  return row;
}
type Row = Awaited<ReturnType<typeof lock>>;

function actorOf(actor:Identity,role:AppRole) {
  if(actor.mode!=="supabase"||!actor.supabaseId||actor.role!==role)return cashFail("ROLE","This account cannot perform that action.");
  return actor;
}

function verifiedOutlet(row:Row,terms:ApprovedCashTerms) {
  const v=row.vendor;
  if(!v||row.vendorId!==terms.vendorId||v.userId!==terms.merchantOwnerId||v.approvalStatus!=="APPROVED"||
     v.proposalOnly||!v.pickupVerified||v.user.role!=="VENDOR"||!v.user.supabaseId||
     row.type!=="GROCERY"||row.fulfillment!=="delivery"||row.currency!=="zar"||
     row.creditAppliedCents!==0||row.stripeSessionId||row.stripePaymentIntentId||row.ozowTransactionId||row.ozowReference||row.paystackAttempt||
     map(row.aiAgentLog).testMode!==false||map(row.aiAgentLog).source!=="noah-commerce"
  )return cashFail("ELIGIBILITY","This order is not eligible for live cash delivery.");
}

async function reviewedBasket(tx:Tx,row:Row,terms:ApprovedCashTerms,now?:Date) {
  const age=now ? now.getTime()-row.createdAt.getTime() : 0;
  if(age<0||age>600_000)return cashFail("EXPIRED","The cash review expired. Request a fresh order quote.");
  if(!validPlace(row.pickup)||!validPlace(row.dropoff)||!map(row.aiAgentLog).route){
    return cashFail("ROUTE","This order is missing the approved delivery route.");
  }
  const lines=row.orderLines;
  if(!lines.length||lines.length>20||lines.some(l=>l.vendorId!==terms.vendorId||!l.productId||
    !Number.isSafeInteger(l.unitCents)||!Number.isSafeInteger(l.quantity)||!Number.isSafeInteger(l.lineTotalCents)||
    l.unitCents*l.quantity!==l.lineTotalCents))return cashFail("BASKET","The approved basket is unavailable.");
  const ids=lines.map(l=>l.productId!);
  // Protect the exact shelf values until the method selection commits.
  await tx.$queryRaw(Prisma.sql`SELECT id FROM "Product" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`);
  const products=await tx.product.findMany({where:{vendorId:terms.vendorId,id:{in:ids}},select:{id:true,name:true,price:true,available:true,priceConfirmed:true}});
  const lookup=new Map(products.map(p=>[p.id,p]));
  const shelf=lines.map(l=>{
    const item=lookup.get(l.productId!);
    if(!item?.available||!item.priceConfirmed||!Number.isFinite(item.price)||
       Math.round(item.price*100)!==l.unitCents||item.name!==l.nameSnapshot){
      return cashFail("SHELF_CHANGED","Stock or a shelf price changed. Review the updated basket.");
    }
    return {productId:item.id,name:item.name,unitCents:l.unitCents,quantity:l.quantity};
  });
  return cashReview(row.id,shelf,Number(map(row.aiAgentLog).transportCents),row.totalCents??NaN,terms);
}

function savedReview(row:Row,terms:ApprovedCashTerms): CashReview {
  const log = map(row.aiAgentLog);
  const cash = map(log.liveCash);
  const review=map(cash.review) as unknown as CashReview;
  const allocationTerms=map(cash.terms);
  if(row.paymentProvider!==LIVE_CASH_PROVIDER||review.bookingId!==row.id||!/^([a-f0-9]{64})$/.test(review.reviewId??"")||
     allocationTerms.revision!==terms.revision||allocationTerms.vendorId!==terms.vendorId||
     allocationTerms.merchantOwnerId!==terms.merchantOwnerId||allocationTerms.goodsCommissionBps!==terms.goodsCommissionBps||
     allocationTerms.generalDeliveryShareBps!==terms.generalDeliveryShareBps||allocationTerms.custody!==terms.custody||
     allocationTerms.fixedDeliveryCents!==terms.fixedDeliveryCents||
     (terms.fixedDeliveryCents!==undefined&&review.deliveryCents!==terms.fixedDeliveryCents)||
     review.totalCents!==row.totalCents||review.deliveryCents!==log.transportCents||
     review.goodsCents!==row.orderLines.reduce((t,l)=>t+l.lineTotalCents,0)){
    return cashFail("REVIEW_CHANGED","Approved cash terms or the booking changed. Ops must review.");
  }
  cashAllocations(review,terms);
  return review;
}

function cashBody(row:Row,patch:Prisma.InputJsonObject):Prisma.InputJsonObject {
  const log=map(row.aiAgentLog) as Prisma.InputJsonObject;
  return {...log,liveCash:{...map(log.liveCash) as Prisma.InputJsonObject,...patch}};
}

export type CashFulfilmentAction =
  | { action:"merchant-accept" | "merchant-ready"; reviewId:string; packed:true }
  | { action:"merchant-reject"; reason:"STOCK_UNAVAILABLE" | "STORE_UNAVAILABLE" }
  | { action:"offer"; driverId:string }
  | { action:"claim" | "arrive" }
  | { action:"pickup"; pin:string }
  | { action:"cancel" | "ops-cancel" };

export const cashFulfilmentRoles = {
  "merchant-accept":"VENDOR","merchant-ready":"VENDOR","merchant-reject":"VENDOR",
  offer:"ADMIN",claim:"DRIVER",pickup:"DRIVER",arrive:"DRIVER",cancel:"USER","ops-cancel":"ADMIN",
} as const satisfies Record<CashFulfilmentAction["action"],AppRole>;

const activeStatuses = ["ASSIGNED","IN_PROGRESS","ARRIVED"] as const;
const bookingOpen = (status: string) => status!=="CANCELLED" && status!=="COMPLETED";
const configList = (env:Record<string,string|undefined>, key:string, id:string) => {
  const values=(env[key]??"").split(",").map(x=>x.trim()).filter(Boolean);
  return values.length>0 && values.length<=50 && values.every(ref) && values.includes(id);
};
function near(driver:Parameters<typeof freshLocation>[0],point:unknown,now:Date,km:number) {
  return freshLocation(driver,now.getTime()) && validPlace(point) &&
    haversineKm(point,{lat:driver.currentLat!,lng:driver.currentLng!})<=km;
}

export const returnReasons=["CUSTOMER_UNAVAILABLE","CUSTOMER_DECLINED","DELIVERY_UNSAFE"] as const;
export type CashRecoveryAction=
  | {action:"request-return";reason:typeof returnReasons[number];confirmed:true}
  | {action:"receive-return" | "close-return";confirmed:true};
export const recoveryRoles={ "request-return":"DRIVER","receive-return":"VENDOR","close-return":"ADMIN" } as const;

export const cashRefundReasons=["WRONG_OR_DAMAGED_GOODS","ORDER_NOT_RECEIVED","AGREED_CANCELLATION"] as const;
export type CashExceptionAction=
  | {action:"report-handover-count"|"report-remittance-count";countedCents:number;confirmed:true}
  | {action:"confirm-tender-returned"|"confirm-remittance-recount"|"record-cash-refund";
      amountCents:number;receiptRef:string;confirmed:true}
  | {action:"request-cash-refund";reason:typeof cashRefundReasons[number];confirmed:true};
export const cashExceptionRoles={
  "report-handover-count":"DRIVER","report-remittance-count":"ADMIN","confirm-tender-returned":"ADMIN",
  "confirm-remittance-recount":"ADMIN","request-cash-refund":"ADMIN","record-cash-refund":"ADMIN",
} as const;
const usableCount=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=100000;
const cashReceiptEvents=["LIVE_CASH_REMITTED","LIVE_CASH_TENDER_RETURNED","LIVE_CASH_RECOUNT_CONFIRMED","LIVE_CASH_REFUND_RECORDED"];
async function reserveUniqueReceipt(tx:Tx,reference:string,code="RECEIPT") {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"live-cash-receipt:"+reference},0))`;
  if(await tx.bookingEvent.count({where:{event:{in:cashReceiptEvents},metadata:{path:["reference"],equals:reference}}}))
    return cashFail(code,"That cash receipt has already been recorded.");
}

function recoveryTerms(row:Row,env:Record<string,string|undefined>) {
  const cash=map(map(row.aiAgentLog).liveCash);
  const terms=storedCashTerms(cash.terms);
  if(row.paymentProvider!==LIVE_CASH_PROVIDER||row.type!=="GROCERY"||row.fulfillment!=="delivery"||row.currency!=="zar"||
     row.vendorId!==terms.vendorId||!cashRecoveryOutlets(env).includes(terms.vendorId)||row.creditAppliedCents!==0||
     row.stripeSessionId||row.stripePaymentIntentId||row.ozowReference||row.ozowTransactionId||row.paystackAttempt||
     map(row.aiAgentLog).testMode!==false||map(row.aiAgentLog).source!=="noah-commerce")
    return cashFail("ORDER","Cash recovery order not found.");
  return terms;
}

/** Serialize new cash intake against merchant pause without affecting existing custody. */
async function assertIntakeOpen(tx: Prisma.TransactionClient, vendorId: string) {
  const [outlet]=await tx.$queryRaw<Array<{acceptingOrders:boolean}>>`
    SELECT "acceptingOrders" FROM "Vendor" WHERE id=${vendorId} FOR SHARE
  `;
  if (!outlet?.acceptingOrders) return cashFail("ELIGIBILITY","This store has paused new cash deliveries.");
}

/** Transactional cash workflow; no provider, push, or payout calls. */
export function liveCashService(db:Db,env:Record<string,string|undefined>=process.env,clock:()=>Date=()=>new Date()) {
  function context(actor:Identity,role:AppRole) {
    const now=clock(), verified=actorOf(actor,role);
    return {actor:verified,now,terms:approvedCashTerms(env,now)};
  }
  return {
    async review(actor: Identity,id:string) {
      const x=context(actor,"USER");
      return db.$transaction(async tx=>{
        const row=await lock(tx,id);
        if(row.userId!==x.actor.userId||row.status!=="PENDING"||row.paymentStatus!=="UNPAID"||
           row.merchantStatus!=="AWAITING_PAYMENT"||row.driverId||row.dispatchReady||row.paymentProvider){
          return cashFail("ORDER","Cash is unavailable for this order.");
        }
        verifiedOutlet(row,x.terms);
        await assertIntakeOpen(tx,x.terms.vendorId);
        return reviewedBasket(tx,row,x.terms,x.now);
      });
    },
    async checkoutState(actor:Identity,id:string) {
      const x=context(actor,"USER");
      return db.$transaction(async tx=>{
        const row=await lock(tx,id);
        if(row.userId!==x.actor.userId||["CANCELLED","COMPLETED"].includes(row.status)||
           row.paymentStatus!=="UNPAID"||row.paymentProvider!==LIVE_CASH_PROVIDER) return null;
        const review=map(map(row.aiAgentLog).liveCash).review;
        const amountCents=map(review).totalCents;
        if(typeof amountCents!=="number"||!Number.isSafeInteger(amountCents)||amountCents<=0||
           amountCents!==row.totalCents)return cashFail("REVIEW_CHANGED","Cash details could not be verified.");
        return { amountCents, paymentStatus:"UNPAID" as const };
      });
    },
    async select(actor:Identity,id:string,consent:CashConsent) {
      const x=context(actor,"USER");
      return db.$transaction(async tx=>{
        const row=await lock(tx,id);
        if(row.userId!==x.actor.userId||row.status!=="PENDING"||row.paymentStatus!=="UNPAID"||
           row.merchantStatus!=="AWAITING_PAYMENT"||row.driverId||row.dispatchReady){
          return cashFail("ORDER","Cash is unavailable for this order.");
        }
        verifiedOutlet(row,x.terms);
        if(row.paymentProvider===LIVE_CASH_PROVIDER){
          const review=savedReview(row,x.terms);verifyCashConsent(review,consent);
          return { ...review,reused:true, paymentStatus:"UNPAID" as const };
        }
        if(row.paymentProvider)return cashFail("PROVIDER","This order already uses another payment method.");
        await assertIntakeOpen(tx,x.terms.vendorId);
        const review=await reviewedBasket(tx,row,x.terms,x.now);
        verifyCashConsent(review,consent);
        // The standard providers and this reservation serialize on the same row.
        const locked=await tx.booking.updateMany({where:{id,paymentStatus:"UNPAID",paymentProvider:null,dispatchReady:false},
          data:{paymentProvider:LIVE_CASH_PROVIDER,aiAgentLog:cashBody(row,{review,terms:x.terms,selectedAt:x.now.toISOString(),custody:"NOT_COLLECTED"})}});
        if(!locked.count)return cashFail("PROVIDER","This order changed. Review it again.");
        await tx.bookingEvent.create({data:{bookingId:id,event:"LIVE_CASH_SELECTED",actorType:"CUSTOMER",actorId:x.actor.userId,
          previousState:"UNPAID",nextState:"UNPAID",metadata:{reviewId:review.reviewId,amountCents:review.totalCents,termsRevision:x.terms.revision}}});
        return {...review,reused:false,paymentStatus:"UNPAID" as const};
      });
    },
    async fulfilment(actor:Identity,id:string,input:CashFulfilmentAction) {
      const action=input.action;
      const x=context(actor,cashFulfilmentRoles[action]);
      const merchant=x.actor.role==="VENDOR", ops=x.actor.role==="ADMIN";
      if((merchant && x.actor.userId!==x.terms.merchantOwnerId) ||
         (ops && !configList(env,"NOWWW_LIVE_COD_OPERATORS",x.actor.userId)) ||
         (x.actor.role==="DRIVER" && !configList(env,"NOWWW_LIVE_COD_GENERALS",x.actor.userId))){
        return cashFail("ROLE","This account is not cleared for live cash fulfilment.");
      }
      return db.$transaction(async tx=>{
        const row=await lock(tx,id);
        if(row.paymentProvider!==LIVE_CASH_PROVIDER||row.paymentStatus!=="UNPAID"||row.paidAt||
           (x.actor.role==="USER"&&row.userId!==x.actor.userId)){
          return cashFail("ORDER","Cash order unavailable.");
        }
        const cash=map(map(row.aiAgentLog).liveCash);
        if(cash.custody!=="NOT_COLLECTED")return cashFail("ORDER","Cash custody has already changed.");
        const offer=map(cash.offer);
        if(cash.returnState) return cashFail("EXCEPTION","This order is in the return workflow.");
        const open=bookingOpen(row.status);
        const snapshot=()=>({ok:true as const,status:row.status,merchantStatus:row.merchantStatus,
          paymentStatus:"UNPAID" as const,assigned:!!row.driverId,reused:true});
        const persist=async(event:string,data:Prisma.BookingUncheckedUpdateInput,metadata:Prisma.InputJsonObject={})=>{
          const changed=await tx.booking.update({where:{id},data:{...data,lifecycleUpdatedAt:x.now}});
          await tx.bookingEvent.create({data:{bookingId:id,event,actorId:x.actor.userId,
            actorType:merchant?"MERCHANT":ops?"OPERATOR":x.actor.role==="DRIVER"?"DRIVER":"CUSTOMER",
            previousState:row.status,nextState:changed.status,
            metadata:{...metadata,merchantBefore:row.merchantStatus,merchantAfter:changed.merchantStatus}}});
          return {ok:true as const,status:changed.status,merchantStatus:changed.merchantStatus,
            paymentStatus:"UNPAID" as const,assigned:!!changed.driverId,reused:false};
        };

        // Cancellation remains possible if shelf stock changed. It cannot mark
        // an in-transit parcel returned or pretend somebody refunded cash.
        if(action==="cancel"||action==="ops-cancel"||action==="merchant-reject"){
          if(row.vendorId!==x.terms.vendorId||row.vendor?.userId!==x.terms.merchantOwnerId)
            return cashFail("ORDER","Cash order unavailable.");
          if(row.status==="CANCELLED")return snapshot();
          if(!["PENDING","ASSIGNED"].includes(row.status)||row.pickupVerified)
            return cashFail("EXCEPTION","Ask Ops to handle the goods already in transit.");
          if(action==="merchant-reject"&&row.status!=="PENDING")
            return cashFail("EXCEPTION","Ask Ops to handle a job that has already been assigned.");
          // Once the kitchen accepted preparation, don't assume a cancelled
          // meal can be sold again. The merchant can recount sellable units.
          await closeCashStock(tx,id,["PREPARING","READY"].includes(row.merchantStatus??"")?"COMMITTED":"RELEASED");
          const result=await persist(action==="merchant-reject"?"LIVE_CASH_MERCHANT_REJECTED":"LIVE_CASH_CANCELLED",
            {status:"CANCELLED",merchantStatus:"CANCELLED",dispatchReady:false,dispatchOpenedAt:null,driverId:null,
              pickupCode:null,otpCode:null,aiAgentLog:cashBody(row,{offer:null,cancelledAt:x.now.toISOString()})},
            {reason:input.action==="merchant-reject"?input.reason:"BEFORE_PICKUP"});
          if(row.driverId)await tx.driver.updateMany({where:{id:row.driverId,status:"BUSY",
            bookings:{none:{status:{in:[...activeStatuses]}}}},data:{status:"ONLINE"}});
          return result;
        }

        if(!open)return cashFail("ORDER","Cash order unavailable.");
        verifiedOutlet(row,x.terms);
        const review=savedReview(row,x.terms);

        if(input.action==="merchant-accept"||input.action==="merchant-ready"){
          if(input.reviewId!==review.reviewId||input.packed!==true) /* explicit full basket check */
            return cashFail("SHELF_CHANGED","Confirm the full reviewed basket and shelf prices again.");
          const from=input.action==="merchant-accept"?"AWAITING_PAYMENT":"PREPARING";
          const to=input.action==="merchant-accept"?"PREPARING":"READY";
          if(row.merchantStatus===to)return snapshot();
          if(row.status!=="PENDING"||row.driverId||row.merchantStatus!==from)
            return cashFail("ORDER","The store cannot change this order at its current stage.");
          const key=input.action==="merchant-accept"?"selectedAt":"merchantAcceptedAt";
          if(cashWindow(cash[key],key,x.now.getTime())!=="OPEN")
            return cashFail("EXPIRED","The store confirmation window expired. Ask Ops to close this order.");
          const current=await reviewedBasket(tx,row,x.terms);
          if(current.reviewId!==review.reviewId)return cashFail("SHELF_CHANGED","Stock or shelf price changed.");
          // Quantity is attested by the store, not inferred from the boolean
          // availability bit. The ready step attests physical picking.
          const stamp=input.action==="merchant-accept"?"merchantAcceptedAt":"merchantReadyAt";
          return persist(input.action==="merchant-accept"?"LIVE_CASH_MERCHANT_ACCEPTED":"LIVE_CASH_MERCHANT_READY",
            {merchantStatus:to,dispatchReady:false,aiAgentLog:cashBody(row,{[stamp]:x.now.toISOString()})},
            {reviewId:review.reviewId,lineCount:row.orderLines.length});
        }

        if(input.action==="offer"){
          if(row.status!=="PENDING"||row.merchantStatus!=="READY"||row.driverId)
            return cashFail("ORDER","The store must finish preparing this order first.");
          if(cashWindow(cash.merchantReadyAt,"merchantReadyAt",x.now.getTime())!=="OPEN")
            return cashFail("EXPIRED","The dispatch window expired. Ask Ops to close this order.");
          const expires=Date.parse(String(offer.expiresAt));
          if(expires>x.now.getTime()){
            if(offer.driverId===input.driverId)return snapshot();
            return cashFail("OFFER","A different General already has the active offer.");
          }
          if(!ref(input.driverId))return cashFail("ROLE","Choose a cleared General.");
          const driver=await tx.driver.findUnique({where:{id:input.driverId},include:{user:{select:{role:true,supabaseId:true}}}});
          if(!driver||driver.user.role!=="DRIVER"||!driver.user.supabaseId||
            !configList(env,"NOWWW_LIVE_COD_GENERALS",driver.userId)||driver.approvalStatus!=="APPROVED"||
            driver.status!=="ONLINE"||!near(driver,row.pickup,x.now,Math.min(5,pilotConfig().dispatchRadiusKm))||
            await tx.booking.count({where:{driverId:driver.id,status:{in:[...activeStatuses]}}})>0)
            return cashFail("ELIGIBILITY","This General is not eligible and nearby.");
          const expiresAt=new Date(x.now.getTime()+pilotConfig().offerTtlSeconds*1000).toISOString();
          // Kept separate from electronic offers and automatic notification
          // queues. No shopper details are placed in the offer response.
          return persist("LIVE_CASH_OFFERED",{aiAgentLog:cashBody(row,{offer:{driverId:driver.id,expiresAt}})},
            {driverId:driver.id,expiresAt});
        }

        const driver=await tx.driver.findUnique({where:{userId:x.actor.userId}});
        if(!driver||driver.approvalStatus!=="APPROVED")return cashFail("ROLE","This General is not cleared.");
        if(action==="claim"){
          if(row.driverId===driver.id&&activeStatuses.some(s=>s===row.status))return snapshot();
          if(row.status!=="PENDING"||row.merchantStatus!=="READY"||row.driverId||offer.driverId!==driver.id||
            !(Date.parse(String(offer.expiresAt))>x.now.getTime()))
            return cashFail("ORDER","No active offer for this General.");
          if(driver.status!=="ONLINE"||!near(driver,row.pickup,x.now,Math.min(5,pilotConfig().dispatchRadiusKm)))
            return cashFail("LOCATION","Go online with a fresh nearby location.");
          const claimed=await tx.driver.updateMany({where:{id:driver.id,status:"ONLINE",approvalStatus:"APPROVED",
            locationUpdatedAt:driver.locationUpdatedAt,currentLat:driver.currentLat,currentLng:driver.currentLng,
            locationAccuracy:driver.locationAccuracy,bookings:{none:{status:{in:[...activeStatuses]}}}},data:{status:"BUSY"}});
          if(!claimed.count)return cashFail("ELIGIBILITY","This General is not available for a new job.");
          return persist("LIVE_CASH_ASSIGNED",{status:"ASSIGNED",driverId:driver.id,dispatchReady:false,
            aiAgentLog:cashBody(row,{offer:null,assignedAt:x.now.toISOString()})});
        }

        if(row.driverId!==driver.id||driver.status!=="BUSY"||row.merchantStatus!=="READY")
          return cashFail("ORDER","No active cash job for this General.");
        if(input.action==="pickup"){
          if(row.pickupVerified&&["IN_PROGRESS","ARRIVED"].includes(row.status))return snapshot();
          if(row.status!=="ASSIGNED"||!near(driver,row.pickup,x.now,.5))
            return cashFail("LOCATION","Reach the store with a current GPS fix before pickup.");
          if(row.otpAttempts>=5)return cashFail("PIN_LOCK","Ask Ops to review the pickup.");
          if(!/^\d{6}$/.test(input.pin)||!otpMatches(row.pickupCode,input.pin)){
            await tx.booking.update({where:{id},data:{otpAttempts:{increment:1}}});
            return {ok:false as const,code:"PIN" as const};
          }
          await closeCashStock(tx,id,"COMMITTED");
          return persist("LIVE_CASH_PICKUP_VERIFIED",{status:"IN_PROGRESS",pickupVerified:true,otpAttempts:0});
        }
        if(action==="arrive"){
          if(row.status==="ARRIVED")return snapshot();
          if(row.status!=="IN_PROGRESS"||!row.pickupVerified||!near(driver,row.dropoff,x.now,.5))
            return cashFail("LOCATION","Reach the delivery point with a current GPS fix after verified pickup.");
          return persist("LIVE_CASH_ARRIVED",{status:"ARRIVED"});
        }
        return cashFail("ORDER","This cash action is not available.");
      });
    },
    async collect(actor:Identity,id:string,input:{amountCents:number;pin:string;confirmed:boolean}) {
      const x=context(actor,"DRIVER");
      return db.$transaction(async tx=>{
        const row=await lock(tx,id);
        verifiedOutlet(row,x.terms);
        const review=savedReview(row,x.terms);
        const driver=await tx.driver.findUnique({where:{userId:x.actor.userId}});
        if(!driver||driver.id!==row.driverId||driver.approvalStatus!=="APPROVED")return cashFail("ROLE","Only the assigned and approved General can record the cash.");
        if(input?.confirmed!==true||input.amountCents!==review.totalCents||!/^\d{6}$/.test(input.pin)){
          return cashFail("AMOUNT","Confirm the exact cash and the customer handover PIN.");
        }
        const prior=map(map(row.aiAgentLog).liveCash);
        if(prior.returnState||prior.exceptionState)return cashFail("EXCEPTION","This order needs Ops review. Do not collect cash.");
        const base={bookingId:id,reviewId:review.reviewId,amountCents:review.totalCents,driverId:driver.id,termsRevision:x.terms.revision};
        if(row.status==="COMPLETED"&&row.paymentStatus==="PAID"&&["WITH_GENERAL","REMITTED"].includes(String(prior.custody))){
          if(!otpMatches(row.otpCode,input.pin))return cashFail("PIN","Handover PIN did not match.");
          const custody=prior.custody==="REMITTED"?"REMITTED":"WITH_GENERAL";
          return {ok:true,reused:true,receipt:{...base,custody} satisfies Receipt} as const;
        }
        if(row.status!=="ARRIVED"||row.paymentStatus!=="UNPAID"||!row.pickupVerified||prior.custody!=="NOT_COLLECTED"){
          return cashFail("ORDER","The cash delivery is not at handover.");
        }
        if(!freshLocation(driver,x.now.getTime())||!validPlace(row.dropoff)||
           haversineKm(row.dropoff,{lat:driver.currentLat!,lng:driver.currentLng!})>.5){
          return cashFail("LOCATION","The General needs a fresh location at the delivery point.");
        }
        if(row.otpAttempts>=5)return cashFail("PIN_LOCK","Ask Ops to review this handover.");
        if(!otpMatches(row.otpCode,input.pin)){
          await tx.booking.update({where:{id},data:{otpAttempts:{increment:1}}});
          return {ok:false,reused:false,code:"PIN"} as const;
        }
        const allocation=cashAllocations(review,x.terms);
        await tx.booking.update({where:{id},data:{status:"COMPLETED",paymentStatus:"PAID",paidAt:x.now,otpVerified:true,
          dispatchReady:false,lifecycleUpdatedAt:x.now,aiAgentLog:cashBody(row,{custody:"WITH_GENERAL",collectedAt:x.now.toISOString()})}});
        // Separate append-only accounting; provider payout ledger is not credited
        // by this cash workflow, to prevent electronic payout of physical cash.
        await tx.bookingEvent.create({data:{bookingId:id,event:"LIVE_CASH_COLLECTED",actorType:"DRIVER",actorId:x.actor.userId,
          previousState:"UNPAID",nextState:"PAID",metadata:{...base,custody:"WITH_GENERAL",allocation,payoutExcluded:true}}});
        await tx.driver.updateMany({where:{id:driver.id,status:"BUSY",bookings:{none:{status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}}},data:{status:"ONLINE"}});
        return {ok:true,reused:false,receipt:{...base,custody:"WITH_GENERAL"} satisfies Receipt} as const;
      });
    },
    async recover(actor:Identity,id:string,input:CashRecoveryAction,releaseReady:boolean) {
      if(!cashRecoveryAllowed(env,releaseReady))return cashFail("DISABLED","Cash recovery is off.");
      const now=clock(),kind=input.action;
      actorOf(actor,recoveryRoles[kind]);
      if(input.confirmed!==true)return cashFail("RETURN","Confirm the physical action.");
      if(kind==="close-return"&&!configList(env,"NOWWW_LIVE_COD_OPERATORS",actor.userId))
        return cashFail("ROLE","This account cannot close a cash return.");
      if(kind==="request-return"&&!configList(env,"NOWWW_LIVE_COD_GENERALS",actor.userId))
        return cashFail("ROLE","This account cannot report a cash return.");
      return db.$transaction(async tx=>{
        const row=await lock(tx,id);
        const terms=recoveryTerms(row,env), review=savedReview(row,terms);
        const stage=map(map(row.aiAgentLog).liveCash);
        if(row.paymentStatus!=="UNPAID"||row.paidAt||!row.pickupVerified||stage.custody!=="NOT_COLLECTED")
          return cashFail("RETURN","An unpaid, picked-up delivery is required. Do not record a refund here.");
        if(stage.exceptionState&&stage.exceptionState!=="TENDER_RETURNED")
          return cashFail("EXCEPTION","Verify the cash discrepancy before closing or returning these goods.");
        const state=stage.returnState;
        const driver=kind==="request-return" ? await tx.driver.findUnique({where:{userId:actor.userId}}) : null;
        if(kind==="request-return"&&(!driver||driver.id!==row.driverId||driver.approvalStatus!=="APPROVED"))
          return cashFail("ROLE","Only the assigned General can request a return.");
        if(kind==="receive-return"&&(actor.userId!==terms.merchantOwnerId||row.vendor?.userId!==actor.userId||
            row.vendor.user.role!=="VENDOR"||!row.vendor.user.supabaseId))
          return cashFail("ROLE","Only the linked outlet owner can acknowledge the return.");
        const next=kind==="request-return"?"REQUESTED":kind==="receive-return"?"RECEIVED":"CLOSED";
        const same={ok:true as const,reused:true,returnState:next};
        if(state===next){
          if(kind==="request-return"&&stage.returnReason!==input.reason)
            return cashFail("RETURN","A different return reason is already recorded.");
          return same;
        }
        // Require each distinct physical handover. Never turn collected cash
        // into a refund or make after-pickup cancellation a one-click action.
        if(kind==="request-return"&&(!returnReasons.includes(input.reason)||state||
            !["IN_PROGRESS","ARRIVED"].includes(row.status)))
          return cashFail("RETURN","The return cannot be started from this stage.");
        if(kind==="receive-return"){
          if(state!=="REQUESTED"||!row.driverId||stage.returnRequestedBy===actor.userId)
            return cashFail("RETURN","Wait for the assigned General to request a return.");
          const returning=await tx.driver.findUnique({where:{id:row.driverId}});
          if(!returning||!near(returning,row.pickup,now,.5))
            return cashFail("LOCATION","Verify the goods at the outlet while the General has a fresh nearby location.");
        }
        if(kind==="close-return"&&(state!=="RECEIVED"||stage.returnReceivedBy===actor.userId||
           stage.returnRequestedBy===actor.userId||actor.userId===row.userId||!ref(stage.returnReceivedBy)))
          return cashFail("RETURN","A separate operator must confirm the store received the goods.");
        const evidence=kind==="request-return"?{returnReason:input.reason,returnRequestedAt:now.toISOString(),returnRequestedBy:actor.userId}:
          kind==="receive-return"?{returnReceivedAt:now.toISOString(),returnReceivedBy:actor.userId}:
          {returnClosedAt:now.toISOString(),returnClosedBy:actor.userId};
        await tx.booking.update({where:{id},data:{dispatchReady:false,lifecycleUpdatedAt:now,
          aiAgentLog:cashBody(row,{returnState:next,...evidence}),
          ...(kind==="close-return"?{status:"CANCELLED",merchantStatus:"CANCELLED",pickupCode:null,otpCode:null}:{}),
        }});
        await tx.bookingEvent.create({data:{bookingId:id,event:"LIVE_CASH_RETURN_"+next,
          actorType:kind==="request-return"?"DRIVER":kind==="receive-return"?"MERCHANT":"OPERATOR",actorId:actor.userId,
          previousState:typeof state==="string"?state:row.status,nextState:next,metadata:{reviewId:review.reviewId,
            ...(kind==="request-return"?{reason:input.reason}:{}),cashCollected:false,refundIssued:false}}});
        if(kind==="close-return"&&row.driverId)await tx.driver.updateMany({where:{id:row.driverId,status:"BUSY",
          bookings:{none:{status:{in:[...activeStatuses]}}}},data:{status:"ONLINE"}});
        return {...same,reused:false};
      });
    },
    async exception(actor:Identity,id:string,input:CashExceptionAction,releaseReady:boolean) {
      if(!cashRecoveryAllowed(env,releaseReady))return cashFail("DISABLED","Cash exception handling is off.");
      const kind=input.action,role=cashExceptionRoles[kind],now=clock();
      actorOf(actor,role);
      const ops=role==="ADMIN";
      if(input.confirmed!==true||!configList(env,ops?"NOWWW_LIVE_COD_OPERATORS":"NOWWW_LIVE_COD_GENERALS",actor.userId))
        return cashFail("ROLE","This account cannot record that cash exception.");
      const refund=kind==="request-cash-refund"||kind==="record-cash-refund";
      if(refund&&env.NOWWW_LIVE_COD_MANUAL_REFUND_ENABLED!=="true")
        return cashFail("DISABLED","Manual refund recording is not enabled.");
      return db.$transaction(async tx=>{
        const row=await lock(tx,id);
        const terms=recoveryTerms(row,env),review=savedReview(row,terms),state=map(map(row.aiAgentLog).liveCash);
        const due=review.totalCents;
        if(ops&&(actor.userId===row.userId||actor.userId===terms.merchantOwnerId))
          return cashFail("ROLE","An independent Ops account is required.");
        async function persist(event:string,patch:Prisma.InputJsonObject,metadata:Prisma.InputJsonObject,refunded=false){
          await tx.booking.update({where:{id},data:{aiAgentLog:cashBody(row,patch),
            lifecycleUpdatedAt:now,...(refunded?{paymentStatus:"REFUNDED" as const}:{}),dispatchReady:false}});
          await tx.bookingEvent.create({data:{bookingId:id,event,actorId:actor.userId,actorType:ops?"OPERATOR":"DRIVER",
            previousState:row.paymentStatus,nextState:refunded?"REFUNDED":row.paymentStatus,
            metadata:{...metadata,reviewId:review.reviewId,payoutExcluded:true}}});
          return {ok:true as const,reused:false};
        }
        if(kind==="report-handover-count"){
          const driver=await tx.driver.findUnique({where:{userId:actor.userId}});
          if(!driver||driver.id!==row.driverId||driver.approvalStatus!=="APPROVED")
            return cashFail("ROLE","Only the assigned General can report this count.");
          if(!usableCount(input.countedCents)||input.countedCents===due)return cashFail("AMOUNT","Report a different counted amount.");
          if(state.exceptionState==="HANDOVER_REVIEW"&&state.exceptionCountedCents===input.countedCents)return {ok:true as const,reused:true};
          if(row.status!=="ARRIVED"||row.paymentStatus!=="UNPAID"||row.paidAt||!row.pickupVerified||
             state.custody!=="NOT_COLLECTED"||state.returnState||state.exceptionState||
             !near(driver,row.dropoff,now,.5))return cashFail("EXCEPTION","Report at the delivery point before starting a return.");
          return persist("LIVE_CASH_HANDOVER_COUNT_REPORTED",{exceptionState:"HANDOVER_REVIEW",exceptionCountedCents:input.countedCents,
            exceptionReportedBy:actor.userId},{countedCents:input.countedCents,expectedCents:due});
        }
        if(kind==="confirm-tender-returned"){
          if(state.exceptionState==="TENDER_RETURNED"&&state.exceptionReceipt===input.receiptRef&&state.exceptionCountedCents===input.amountCents)
            return {ok:true as const,reused:true};
          if(state.exceptionState!=="HANDOVER_REVIEW"||state.exceptionReportedBy===actor.userId||
             row.status!=="ARRIVED"||row.paymentStatus!=="UNPAID"||state.custody!=="NOT_COLLECTED"||
             !usableCount(input.amountCents)||input.amountCents!==state.exceptionCountedCents||!ref(input.receiptRef))
            return cashFail("EXCEPTION","Verify that the counted tender was returned and record its evidence.");
          await reserveUniqueReceipt(tx,input.receiptRef);
          return persist("LIVE_CASH_TENDER_RETURNED",{exceptionState:"TENDER_RETURNED",exceptionReceipt:input.receiptRef},
            {returnedCents:input.amountCents,reference:input.receiptRef,noPaymentCollected:true});
        }
        const collected=await tx.bookingEvent.findMany({where:{bookingId:id,event:"LIVE_CASH_COLLECTED"},select:{actorId:true,metadata:true},take:2});
        const original=map(collected[0]?.metadata);
        if(row.status!=="COMPLETED"||collected.length!==1||!collected[0].actorId||
           collected[0].actorId===actor.userId||original.amountCents!==due||original.bookingId!==id||original.reviewId!==review.reviewId)
          return cashFail("EXCEPTION","A verified completed cash collection is required.");
        if(kind==="report-remittance-count"){
          if(!usableCount(input.countedCents)||input.countedCents===due)return cashFail("AMOUNT","Report a different counted amount.");
          if(row.paymentStatus!=="PAID"||state.custody!=="WITH_GENERAL")return cashFail("EXCEPTION","No open cash custody is available to review.");
          if(state.exceptionState==="REMITTANCE_REVIEW"&&state.exceptionCountedCents===input.countedCents&&
             state.exceptionReportedBy===actor.userId)return {ok:true as const,reused:true};
          if(state.exceptionState)return cashFail("EXCEPTION","Ops is already reviewing a discrepancy.");
          return persist("LIVE_CASH_REMITTANCE_COUNT_REPORTED",{exceptionState:"REMITTANCE_REVIEW",exceptionCountedCents:input.countedCents,
            exceptionReportedBy:actor.userId},{countedCents:input.countedCents,expectedCents:due});
        }
        if(kind==="confirm-remittance-recount"){
          if(state.exceptionState==="RECOUNT_CONFIRMED"&&state.exceptionReceipt===input.receiptRef&&input.amountCents===due)
            return {ok:true as const,reused:true};
          if(state.exceptionState!=="REMITTANCE_REVIEW"||state.exceptionReportedBy===actor.userId||
             row.paymentStatus!=="PAID"||state.custody!=="WITH_GENERAL"||input.amountCents!==due||!ref(input.receiptRef))
            return cashFail("EXCEPTION","Another operator must confirm the exact recount before remittance.");
          await reserveUniqueReceipt(tx,input.receiptRef);
          return persist("LIVE_CASH_RECOUNT_CONFIRMED",{exceptionState:"RECOUNT_CONFIRMED",exceptionReceipt:input.receiptRef},
            {countedCents:due,reference:input.receiptRef});
        }
        const receipts=await tx.bookingEvent.findMany({where:{bookingId:id,event:"LIVE_CASH_REMITTED"},select:{metadata:true},take:2});
        if(state.custody!=="REMITTED"||receipts.length!==1||map(receipts[0].metadata).amountCents!==due)
          return cashFail("EXCEPTION","Reconcile the original cash first.");
        if(kind==="request-cash-refund"){
          if(!cashRefundReasons.includes(input.reason))return cashFail("EXCEPTION","Choose a refund reason.");
          if(state.refundState==="REQUESTED"&&state.refundRequestedBy===actor.userId&&state.refundReason===input.reason)
            return {ok:true as const,reused:true};
          if(state.refundState||row.paymentStatus!=="PAID")return cashFail("EXCEPTION","This order cannot be requested again.");
          return persist("LIVE_CASH_REFUND_REQUESTED",{refundState:"REQUESTED",refundRequestedBy:actor.userId,refundReason:input.reason},
            {reason:input.reason,amountCents:due});
        }
        if(kind==="record-cash-refund"){
          if(state.refundState==="RECORDED"&&row.paymentStatus==="REFUNDED"&&state.refundReceipt===input.receiptRef&&input.amountCents===due)
            return {ok:true as const,reused:true};
          if(state.refundState!=="REQUESTED"||!ref(state.refundRequestedBy)||state.refundRequestedBy===actor.userId||
             row.paymentStatus!=="PAID"||input.amountCents!==due||!ref(input.receiptRef))
            return cashFail("EXCEPTION","A different operator must confirm the full physical refund and its receipt.");
          await reserveUniqueReceipt(tx,input.receiptRef);
          return persist("LIVE_CASH_REFUND_RECORDED",{refundState:"RECORDED",refundReceipt:input.receiptRef,refundRecordedBy:actor.userId},
            {amountCents:due,reference:input.receiptRef,physicalRefundConfirmed:true},true);
        }
        return cashFail("EXCEPTION","This action is not available.");
      });
    },
    async remit(actor:Identity,id:string,input:{amountCents:number;receiptRef:string;confirmed:boolean},recovery=false) {
      const x=recovery?{actor:actorOf(actor,"ADMIN"),now:clock(),terms:null}:context(actor,"ADMIN");
      if(recovery&&(!cashRecoveryAllowed(env,true)||!configList(env,"NOWWW_LIVE_COD_OPERATORS",actor.userId)))
        return cashFail("ROLE","Only a cleared operator can reconcile cash during recovery.");
      return db.$transaction(async tx=>{
        const row=await lock(tx,id);
        const terms=x.terms??recoveryTerms(row,env);
        if(!recovery)verifiedOutlet(row,terms);
        const review=savedReview(row,terms);
        const prior=map(map(row.aiAgentLog).liveCash);
        if(input?.confirmed!==true||input.amountCents!==review.totalCents||!ref(input.receiptRef)||
           row.status!=="COMPLETED"||row.paymentStatus!=="PAID"||x.actor.userId===row.userId){
          return cashFail("REMIT","An approved operator must confirm the original amount and custody receipt.");
        }
        const source=await tx.bookingEvent.findMany({where:{bookingId:id,event:"LIVE_CASH_COLLECTED"},select:{actorId:true,metadata:true},take:2});
        if(source.length!==1||!source[0].actorId||source[0].actorId===x.actor.userId){
          return cashFail("REMIT","A different operator must verify the General’s cash collection.");
        }
        const sourceMeta=map(source[0].metadata);
        if(sourceMeta.bookingId!==id||sourceMeta.amountCents!==review.totalCents||
           sourceMeta.reviewId!==review.reviewId||sourceMeta.payoutExcluded!==true||sourceMeta.custody!=="WITH_GENERAL")
          return cashFail("REMIT","The original cash receipt is not independently recorded.");
        if(prior.exceptionState==="REMITTANCE_REVIEW")
          return cashFail("EXCEPTION","A cash discrepancy needs an independent recount.");
        if(prior.custody==="REMITTED"){
          if(prior.remittanceRef!==input.receiptRef)return cashFail("REMIT","A different remittance is already recorded.");
          return {custody:"REMITTED" as const,reused:true,amountCents:review.totalCents};
        }
        if(prior.custody!=="WITH_GENERAL")return cashFail("REMIT","No General custody is open for this order.");
        await reserveUniqueReceipt(tx,input.receiptRef,"REMIT");
        await tx.booking.update({where:{id},data:{aiAgentLog:cashBody(row,{custody:"REMITTED",
          remittanceRef:input.receiptRef,remittedAt:x.now.toISOString(),custodyParty:terms.custody})}});
        await tx.bookingEvent.create({data:{bookingId:id,event:"LIVE_CASH_REMITTED",actorType:"OPERATOR",actorId:x.actor.userId,
          previousState:"WITH_GENERAL",nextState:"REMITTED",metadata:{amountCents:review.totalCents,reference:input.receiptRef,
            custodyParty:terms.custody,payoutExcluded:true}}});
        return {custody:"REMITTED" as const,reused:false,amountCents:review.totalCents};
      });
    },
  };
}
