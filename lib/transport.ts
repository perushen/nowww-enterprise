import { pilotConfig } from "@/lib/pilot-config";
import { paymentMode, hasPayments } from "@/lib/env";
import { freshLocation, nearPickup } from "@/lib/dispatch";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getMapboxToken } from "@/lib/mapbox";
import { fareForDistance } from "@/lib/ride/tariffs";
import { isActiveRideProductId, RIDE_PRODUCTS } from "@/lib/ride/products";
import { haversineKm } from "@/lib/ride/geo";
import { signQuote, verifyQuote } from "@/lib/agent-commerce";
import { generateOtp } from "@/lib/otp";
import { requireReviewedBooking,uniqueConfirmationConflict } from "@/lib/reviewed-confirmation";
import { ValidationError } from "@/lib/validate";
export type Place = { address: string; lat: number; lng: number };
export type RoadRoute = { distanceKm: number; durationMin: number; geometry: { type: "LineString"; coordinates: [number,number][] } };
export type TransportQuote = { kind: "transport"; id: string; userId: string; expiresAt: number; service: "RIDE" | "DELIVERY"; productId: string; pickup: Place; dropoff: Place; route: RoadRoute; totalCents: number; testMode: boolean; availableDrivers: number; fare?: ReturnType<typeof fareForDistance> };
export function validPlace(value: unknown): value is Place {
  const p = value as Place | null;
  return !!p && typeof p.address === "string" && p.address.trim().length >= 3 && p.address.length <= 300 && typeof p.lat === "number" && Number.isFinite(p.lat) && Math.abs(p.lat)<=90 && typeof p.lng === "number" && Number.isFinite(p.lng) && Math.abs(p.lng)<=180;
}
export function testTransportMode() {
  if (paymentMode() === "test") return true;
  if (!hasPayments()) throw new Error("Payments are not configured. No request has been created.");
  if (process.env.NOWWW_LIVE_TRANSPORT !== "true") throw new Error("Live transport is not enabled. Pilot area and fares must be approved first.");
  return false;
}
function isRoadGeometry(value: RoadRoute["geometry"] | null | undefined): boolean {
  return value?.type === "LineString" && Array.isArray(value.coordinates) && value.coordinates.length >= 2 &&
    value.coordinates.every(point => Array.isArray(point) && point.length === 2 &&
      Number.isFinite(point[0]) && Math.abs(point[0]) <= 180 &&
      Number.isFinite(point[1]) && Math.abs(point[1]) <= 90);
}

export async function roadRoute(pickup: Place, dropoff: Place): Promise<RoadRoute> {
  if (!validPlace(pickup) || !validPlace(dropoff)) throw new Error("Select valid pickup and destination addresses.");
  if (haversineKm(pickup,dropoff)<0.05) throw new ValidationError("Pickup and destination must be different.");
  const token = getMapboxToken();
  if (!token) throw new Error("Routing is unavailable. No fare has been issued.");
  const url = new URL(`https://api.mapbox.com/directions/v5/mapbox/driving/${pickup.lng},${pickup.lat};${dropoff.lng},${dropoff.lat}`);
  url.searchParams.set("geometries","geojson");url.searchParams.set("overview","simplified");url.searchParams.set("access_token",token);
  let res: Response;
  try { res = await fetch(url,{signal:AbortSignal.timeout(12000)}); }
  catch { throw new Error("Road routing is unavailable. Please try again."); }
  if (!res.ok) throw new Error("Road routing is unavailable. Please try again.");
  const data = await res.json();
  if (data?.code === "NoRoute" || data?.code === "NoSegment") {
    throw new ValidationError("No drivable route connects these addresses. Choose another pickup or destination.");
  }
  if (data?.code && data.code !== "Ok") throw new Error("Road routing is unavailable. Please try again.");
  const route = data?.routes?.[0];
  if (!route || !Number.isFinite(route.distance) || !Number.isFinite(route.duration) || route.distance<=0 || route.duration<=0 || !isRoadGeometry(route.geometry)) throw new Error("No drivable route was found.");
  const distanceKm=route.distance/1000;
  if (distanceKm>pilotConfig().maxTripKm) throw new ValidationError("This trip is outside the configured service distance. Choose a closer destination.");
  // The preview and signed quote share this road line. Keep the measured fare
  // inputs intact and bound only diagram detail so a long line fits checkout.
  const points: [number, number][] = route.geometry.coordinates;
  const last = points.length - 1;
  const stride = Math.ceil(last / 127);
  const coordinates = stride === 1 ? points : points.filter((_, i) => i % stride === 0 || i === last);
  return {distanceKm, durationMin: route.duration / 60, geometry: { type: "LineString", coordinates }};
}
export function transportFare(route: RoadRoute, productId: string, service: "RIDE" | "DELIVERY" = "RIDE") {
  return fareForDistance(route.distanceKm, productId, service).totalCents;
}
export async function nearbyDrivers(pickup: Place, productId?: string) {
  const drivers=await prisma.driver.findMany({where:{approvalStatus:"APPROVED",status:"ONLINE",bookings:{none:{status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}},locationUpdatedAt:{gte:new Date(Date.now()-pilotConfig().locationFreshnessSeconds*1000)},...(productId?{rideProduct:productId}:{})},select:{id:true,currentLat:true,currentLng:true,locationAccuracy:true,locationUpdatedAt:true}});
  return drivers.filter(d=>freshLocation(d) && nearPickup(d,pickup));
}
export async function prepareTransport(userId:string, body:{pickup?:unknown;dropoff?:unknown;service?:unknown;productId?:unknown}):Promise<TransportQuote> {
  if (!validPlace(body.pickup)||!validPlace(body.dropoff)) throw new ValidationError("Choose pickup and destination from the address suggestions.");
  if (!["RIDE","DELIVERY"].includes(String(body.service))) throw new ValidationError("Choose a ride or parcel delivery.");
  const service=body.service as "RIDE"|"DELIVERY";
  const productId=service==="DELIVERY"?"go":body.productId??"go";
  if (!isActiveRideProductId(productId)) throw new ValidationError("Choose nowww Go, Comfort or XL for a new ride.");
  const testMode=testTransportMode();
  const route=await roadRoute(body.pickup,body.dropoff);
  const drivers=await nearbyDrivers(body.pickup,service==="RIDE"?productId:undefined);
  return {kind:"transport",id:randomUUID(),userId,expiresAt:Date.now()+600000,service,productId,pickup:body.pickup,dropoff:body.dropoff,route,totalCents:transportFare(route,productId,service),fare:fareForDistance(route.distanceKm,productId,service),testMode,availableDrivers:drivers.length};
}
export type FareOption = { productId: string; totalCents: number };

/**
 * Every tier priced off the route that was already measured.
 *
 * So a person can see what each ride costs without asking for separate quotes and
 * paying Mapbox for separate routes. There is nothing estimated about these: the
 * distance is the same measured road distance the signed quote used, and the
 * price comes from the same fareForDistance call, so the number against a tier
 * here is the number a quote for that tier would produce.
 *
 * DELIBERATELY NOT PART OF TransportQuote, and therefore not signed.
 * confirmTransport charges quote.totalCents directly from the signed payload and
 * never re-derives it, which makes that payload the only thing deciding how much
 * money moves. There is no reason to put a display convenience inside it. These
 * travel beside the quote in the response instead, so the signed bytes are
 * exactly what they were before this existed.
 *
 * A tier that cannot be priced is left out rather than shown at zero, and cannot
 * fail the quote that has already succeeded.
 */
export function fareOptions(distanceKm: number, service: "RIDE" | "DELIVERY"): FareOption[] {
  if (service !== "RIDE") return [];
  const options: FareOption[] = [];
  for (const product of RIDE_PRODUCTS) {
    try { options.push({ productId: product.id, totalCents: fareForDistance(distanceKm, product.id, "RIDE").totalCents }); }
    catch { /* An unpriceable tier is not offered. */ }
  }
  return options;
}

export class TransportConfirmationRejected extends Error {}
export const signTransport=(quote:TransportQuote)=>signQuote(quote as never);
export function verifyTransport(token:unknown,userId:string) {
  const quote=verifyQuote(token,userId) as unknown as TransportQuote;
  if (quote.kind!=="transport"||!["RIDE","DELIVERY"].includes(quote.service)||!validPlace(quote.pickup)||!validPlace(quote.dropoff)) throw new TransportConfirmationRejected("Invalid transport quote");
  return quote;
}
export async function confirmTransport(quote:TransportQuote) {
  const id="trip_"+quote.id;
  const log={source:"transport",productId:quote.productId,fare:quote.fare||null,route:quote.route,totalCents:quote.totalCents,transportCents:quote.totalCents,testMode:quote.testMode};
  const binding={id,userId:quote.userId,type:quote.service,totalCents:quote.totalCents,vendorId:null,fulfillment:"delivery",pickup:quote.pickup,dropoff:quote.dropoff,log,legacyTransportQuoteId:quote.id};
  const existing=await prisma.booking.findUnique({where:{id}});
  if(existing)return requireReviewedBooking(existing,binding);
  if (quote.testMode!==testTransportMode()) throw new TransportConfirmationRejected("Payment mode changed. Request a new quote.");
  if (quote.service==="RIDE"&&!isActiveRideProductId(quote.productId)) throw new TransportConfirmationRejected("That ride category is no longer available. Get a new fare for nowww Go, Comfort or XL.");
  if (!(await nearbyDrivers(quote.pickup,quote.service==="RIDE"?quote.productId:undefined)).length) throw new TransportConfirmationRejected("No nearby Admiral is available. No request has been created.");
  // A new booking and its CREATED history are one commit. A concurrent loser
  // must recover the already-committed original, never append another event.
  try{
    return await prisma.$transaction(async tx=>{
      const created=await tx.booking.create({data:{
        id,userId:quote.userId,type:quote.service,total:quote.totalCents/100,totalCents:quote.totalCents,currency:"zar",pickup:quote.pickup,dropoff:quote.dropoff,fulfillment:"delivery",dispatchReady:true,otpCode:generateOtp(6),pickupCode:quote.service==="DELIVERY"?generateOtp(6):null,
        aiAgentLog:{...log,quoteId:quote.id,approvedAt:new Date().toISOString()},
      }});
      requireReviewedBooking(created,binding);
      await tx.bookingEvent.create({data:{id:"created:"+id,bookingId:id,event:"CREATED",actorType:"CUSTOMER",actorId:quote.userId,nextState:"PENDING",metadata:{source:"transport",service:quote.service,productId:quote.productId,totalCents:quote.totalCents,quoteId:quote.id}}});
      return created;
    });
  }catch(error){
    if(uniqueConfirmationConflict(error)){
      const winner=await prisma.booking.findUnique({where:{id}});
      if(winner)return requireReviewedBooking(winner,binding);
    }
    // Unknown commit acknowledgement is not a rejection or permission to
    // create a different request. An exact owned read can recover it later.
    throw error;
  }
}
