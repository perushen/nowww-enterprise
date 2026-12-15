import { heldCashStock, holdCashStock } from "./inventory";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { Identity } from "@/lib/auth/identity";
import { commerceType, validateBasket } from "@/lib/agent-commerce";
import { verifyCheckoutSpend, type CheckoutSpendLimit } from "@/lib/checkout-spend-limit";
import { freshLocation } from "@/lib/dispatch";
import { pilotConfig } from "@/lib/pilot-config";
import { generateOtp } from "@/lib/otp";
import { haversineKm } from "@/lib/ride/geo";
import { validPlace, type Place, type RoadRoute } from "@/lib/transport";
import { isCashCustomer } from "./customer-http";
import { approvedCashTerms, cashFail, cashReview, LIVE_CASH_PROVIDER, type ApprovedCashTerms } from "./policy";
import { cashIntakeAllowed } from "./release";

type Env=Record<string,string|undefined>;
type Tx=Prisma.TransactionClient;
type Line={productId:string;quantity:number;name:string;unitCents:number};
type Offer={id:string;buyer:string;vendorId:string;termsHash:string;expiresAt:number;pickup:Place;dropoff:Place;
  route:RoadRoute;items:Line[];fee:number;total:number;merchant:string;spendLimit?:CheckoutSpendLimit};
type Options={
  env:Env;
  release:boolean;
  clock?:()=>Date;
  route:(pickup:Place,dropoff:Place)=>Promise<RoadRoute>;
  fee:(route:RoadRoute)=>number;
};

function termsHash(terms:ApprovedCashTerms){return createHash("sha256").update(JSON.stringify(terms)).digest("hex");}
function asPoint(p:unknown):Place {
  if(!validPlace(p))return cashFail("ROUTE","Choose a verified delivery address.");
  return {address:p.address.trim(),lat:p.lat,lng:p.lng};
}
function pointEqual(a:Place,b:Place){return a.address===b.address&&a.lat===b.lat&&a.lng===b.lng;}
function secret(env:Env){
  const key=env.NOWWW_LIVE_COD_QUOTE_SECRET;
  if(!key||key.length<32)return cashFail("TERMS","Cash delivery quotes are not configured.");
  return key;
}
function mac(key:string,payload:string){return createHmac("sha256",key).update("NOWWW:COD:QUOTE:v1:"+payload).digest();}
function sign(key:string,q:Offer){
  const payload=Buffer.from(JSON.stringify(q)).toString("base64url");
  const token=payload+"."+mac(key,payload).toString("base64url");
  if(token.length>32000)return cashFail("ROUTE","The delivery route could not be confirmed.");
  return token;
}
function read(key:string,token:string):Offer{
  if(typeof token!=="string"||token.length>32000||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token))
    return cashFail("CONSENT","Review a fresh cash quote.");
  const [p,s]=token.split(".");
  const macSeen=Buffer.from(s,"base64url"),expected=mac(key,p);
  if(macSeen.length!==expected.length||!timingSafeEqual(macSeen,expected))
    return cashFail("CONSENT","Review a fresh cash quote.");
  try{return JSON.parse(Buffer.from(p,"base64url").toString("utf8")) as Offer;}
  catch{return cashFail("CONSENT","Review a fresh cash quote.");}
}
function roadProof(result:RoadRoute,from:Place,to:Place,maxKm:number):RoadRoute{
  const line=result?.geometry?.coordinates;
  if(!Number.isFinite(result?.distanceKm)||result.distanceKm<=0||result.distanceKm>maxKm||
     result.distanceKm+.05<haversineKm(from,to)||
     !Number.isFinite(result.durationMin)||result.durationMin<=0||result.durationMin>120||
     result.geometry?.type!=="LineString"||!Array.isArray(line)||line.length<2||line.length>20000||
     line.some(p=>!Array.isArray(p)||p.length!==2||!Number.isFinite(p[0])||!Number.isFinite(p[1])||Math.abs(p[0])>180||Math.abs(p[1])>90)){
    return cashFail("ROUTE","No verified road route serves that address.");
  }
  for(const [point, coords] of [[from,line[0]],[to,line[line.length-1]]] as const){
    if(haversineKm(point,{lng:coords[0],lat:coords[1]})>.25)return cashFail("ROUTE","The road route does not reach the confirmed address.");
  }
  const every=Math.max(1,Math.ceil(line.length/150));
  return {distanceKm:result.distanceKm,durationMin:result.durationMin,geometry:{type:"LineString",
    coordinates:line.filter((_,index)=>index===0||index===line.length-1||index%every===0)}};
}

export function cashQuoteService(db:Pick<PrismaClient,"$transaction">,d:Options) {
  const clock=d.clock??(()=>new Date());
  function context(actor:Identity){
    if(!cashIntakeAllowed(d.env,d.release))return cashFail("DISABLED","Cash delivery is not available.");
    if(!isCashCustomer(d.env,actor))return cashFail("ROLE","Cash delivery is not available.");
    const now=clock(),terms=approvedCashTerms(d.env,now);
    const maxKm=Number(d.env.NOWWW_LIVE_COD_MAX_ROAD_KM);
    if(!Number.isFinite(maxKm)||maxKm<1||maxKm>20)return cashFail("TERMS","The store’s cash delivery area is not approved.");
    return {now,terms,maxKm,key:secret(d.env)};
  }

  async function current(tx:Tx, terms:ApprovedCashTerms, basket:ReturnType<typeof validateBasket>, reserve=false) {
    // Use locks only for local database work, never during routing.
    await tx.$queryRaw`SELECT id FROM "Vendor" WHERE id=${terms.vendorId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${terms.merchantOwnerId} FOR SHARE`;
    const vendor=await tx.vendor.findUnique({where:{id:terms.vendorId},include:{user:{select:{address:true,supabaseId:true,role:true}}}});
    if(!vendor?.pickupVerified||vendor.approvalStatus!=="APPROVED"||vendor.proposalOnly||!vendor.acceptingOrders||
       vendor.userId!==terms.merchantOwnerId||vendor.user.role!=="VENDOR"||!vendor.user.supabaseId||
       !vendor.services.includes("GROCERY"))return cashFail("ELIGIBILITY","This store is not accepting cash deliveries.");
    const ids=basket.map(l=>l.productId);
    const counts=await tx.$queryRaw<Array<{id:string;stockRemaining:number|null}>>(Prisma.sql`
      SELECT id,"stockRemaining" FROM "Product" WHERE "vendorId"=${terms.vendorId}
      AND id IN (${Prisma.join(ids)}) ORDER BY id ${reserve?Prisma.sql`FOR UPDATE`:Prisma.sql`FOR SHARE`}
    `);
    const stock=new Map(counts.map(p=>[p.id,p.stockRemaining]));
    const held=await heldCashStock(tx,ids);
    const products=await tx.product.findMany({where:{id:{in:ids},vendorId:terms.vendorId,available:true,priceConfirmed:true}});
    const byId=new Map(products.map(p=>[p.id,p]));
    const items:Line[]=basket.map(l=>{
      const p=byId.get(l.productId);
      if(!p||commerceType(p.category)!=="GROCERY"||!Number.isFinite(p.price))
        return cashFail("SHELF_CHANGED","A basket item is not confirmed for sale. Update your basket.");
      const count=stock.get(l.productId);
      if(count==null||count-(held.get(l.productId)??0)<l.quantity)return cashFail("SHELF_CHANGED","Stock is not confirmed for the requested quantity. Review your basket.");
      return {...l,name:p.name,unitCents:Math.round(p.price*100)};
    });
    return {items,merchant:vendor.businessName,pickup:asPoint(vendor.user.address)};
  }

  async function available(tx:Tx,pickup:Place,at:Date) {
    const cohort=(d.env.NOWWW_LIVE_COD_GENERALS??"").split(",").map(s=>s.trim()).filter(Boolean);
    if(!cohort.length||cohort.length>50||cohort.some(id=>!/^[A-Za-z0-9_-]{3,96}$/.test(id)))
      return cashFail("ELIGIBILITY","No pilot General is available right now.");
    const drivers=await tx.driver.findMany({where:{userId:{in:cohort},user:{role:"DRIVER",supabaseId:{not:null}},
      approvalStatus:"APPROVED",status:"ONLINE",bookings:{none:{status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}}}});
    if(!drivers.some(g=>freshLocation(g,at.getTime())&&haversineKm(pickup,{lat:g.currentLat!,lng:g.currentLng!})<=Math.min(5,pilotConfig().dispatchRadiusKm)))
      return cashFail("ELIGIBILITY","No pilot General is available right now.");
  }

  return {
    async quote(actor:Identity,basketInput:unknown,destination:unknown,spendLimit?:CheckoutSpendLimit){
      const x=context(actor), dropoff=asPoint(destination), basket=validateBasket(basketInput);
      const shelf=await db.$transaction(async tx=>{
        const state=await current(tx,x.terms,basket);
        await available(tx,state.pickup,x.now);
        return state;
      });
      const route=await d.route(shelf.pickup,dropoff).then(r=>roadProof(r,shelf.pickup,dropoff,x.maxKm),
        ()=>cashFail("ROUTE","Road routing is unavailable. No order was placed."));
      const fee=x.terms.fixedDeliveryCents??d.fee(route);
      const id="cod_"+randomUUID();
      const goods=shelf.items.reduce((sum,l)=>sum+l.unitCents*l.quantity,0);
      const total=goods+fee;
      verifyCheckoutSpend(spendLimit,goods,total);
      const review=cashReview(id,shelf.items,fee,total,x.terms);
      const expiresAt=Math.min(x.now.getTime()+300_000,Date.parse(x.terms.expiresAt));
      if(expiresAt<=clock().getTime())return cashFail("EXPIRED","The cash quote expired.");
      const token=sign(x.key,{id,buyer:actor.userId,vendorId:x.terms.vendorId,termsHash:termsHash(x.terms),expiresAt,
        pickup:shelf.pickup,dropoff,route,items:shelf.items,fee,total,merchant:shelf.merchant,spendLimit});
      return {token,quote:{items:shelf.items,merchant:shelf.merchant,deliveryCents:fee,totalCents:review.totalCents,
        fulfillment:"delivery" as const,expiresAt}};
    },
    async confirm(actor:Identity,input:{token:string;totalCents:number;confirmed:true}){
      const x=context(actor), q=read(x.key,input.token);
      if(!q||q.buyer!==actor.userId||q.vendorId!==x.terms.vendorId||q.termsHash!==termsHash(x.terms)||
         !Number.isSafeInteger(q.expiresAt)||q.expiresAt<=x.now.getTime()||!/^cod_[a-f0-9-]{36}$/.test(q.id)||
         input.confirmed!==true||input.totalCents!==q.total)
        return cashFail("CONSENT","The cash quote changed or expired. Review it again.");
      verifyCheckoutSpend(q.spendLimit,q.items.reduce((sum,l)=>sum+l.unitCents*l.quantity,0),q.total);
      const review=cashReview(q.id,q.items,q.fee,q.total,x.terms);
      // Serialize this signed proposal ID before looking for a previous result.
      return db.$transaction(async tx=>{
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"live-cash-quote:"+q.id},0))`;
        const prior=await tx.booking.findUnique({where:{id:q.id},select:{userId:true,totalCents:true,paymentProvider:true,paymentStatus:true,status:true}});
        if(prior){
          if(prior.userId!==actor.userId||prior.paymentProvider!==LIVE_CASH_PROVIDER||prior.totalCents!==q.total||prior.status==="CANCELLED")
            return cashFail("ORDER","This cash quote cannot be used again.");
          return {bookingId:q.id,reused:true,paymentStatus:prior.paymentStatus};
        }
        const now=clock();
        if(q.expiresAt<=now.getTime())return cashFail("EXPIRED","The cash quote expired.");
        const shelf=await current(tx,x.terms,q.items,true);
        const same=cashReview(q.id,shelf.items,q.fee,q.total,x.terms);
        if(!pointEqual(shelf.pickup,q.pickup)||same.reviewId!==review.reviewId)
          return cashFail("SHELF_CHANGED","Stock, price or pickup changed. Review a new quote.");
        await available(tx,shelf.pickup,now);
        await tx.booking.create({data:{
          id:q.id,userId:actor.userId,vendorId:q.vendorId,type:"GROCERY",fulfillment:"delivery",
          pickup:q.pickup,dropoff:q.dropoff,total:q.total/100,totalCents:q.total,currency:"zar",
          status:"PENDING",paymentStatus:"UNPAID",paymentProvider:LIVE_CASH_PROVIDER,merchantStatus:"AWAITING_PAYMENT",
          dispatchReady:false,pickupCode:generateOtp(6),otpCode:generateOtp(6),
          aiAgentLog:{source:"noah-commerce",testMode:false,fulfillment:"delivery",quoteId:q.id,
            transportCents:q.fee,route:q.route,liveCash:{review,terms:x.terms,selectedAt:now.toISOString(),custody:"NOT_COLLECTED"}},
          orderLines:{create:q.items.map(l=>({vendorId:q.vendorId,productId:l.productId,nameSnapshot:l.name,
            quantity:l.quantity,unitCents:l.unitCents,lineTotalCents:l.unitCents*l.quantity,categorySnapshot:"GROCERY"}))},
        }});
        await holdCashStock(tx,q.id,shelf.items,new Date(x.terms.expiresAt));
        await tx.bookingEvent.create({data:{bookingId:q.id,event:"LIVE_CASH_SELECTED",actorType:"CUSTOMER",actorId:actor.userId,
          previousState:"UNPAID",nextState:"UNPAID",metadata:{reviewId:review.reviewId,amountCents:q.total,termsRevision:x.terms.revision}}});
        return {bookingId:q.id,reused:false,paymentStatus:"UNPAID" as const};
      });
    },
  };
}
