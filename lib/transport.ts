import { assertTransportNotFenced, lockTransportOriginal, markTransportRecoveryBooked } from "@/lib/transport-recovery";
import { pilotConfig } from "@/lib/pilot-config";
import { paymentMode, hasPayments } from "@/lib/env";
import { freshLocation, nearPickup } from "@/lib/dispatch";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getMapboxToken } from "@/lib/mapbox";
import { fareForDistance } from "@/lib/ride/tariffs";
import { RIDE_PRODUCTS, getRideProduct } from "@/lib/ride/products";
import { haversineKm } from "@/lib/ride/geo";
import { signQuote, verifyQuote } from "@/lib/agent-commerce";
import { generateOtp } from "@/lib/otp";
import { recordBookingEvent } from "@/lib/booking-events";
import { optionalString, ValidationError } from "@/lib/validate";
import { assertTransportServiceArea, withinTransportServiceArea } from "@/lib/service-area";
import { validateParcelDetails, type ParcelDetails } from "@/lib/parcel";
import { redactContactDetails } from "@/lib/chat";
import { evaluateDriverDocumentExpiry, expiryDocumentSelect } from "@/lib/driver-document-expiry";
import type { Prisma } from "@prisma/client";
import { assertServiceIntake, lockAndAssertServiceIntake, ServiceIntakeError } from "@/lib/service-intake-store";
export type Place = { address: string; lat: number; lng: number; instructions?: string };
export type RoadRoute = { distanceKm: number; durationMin: number; geometry: { type: "LineString"; coordinates: [number,number][] } };
export type TransportQuote = { kind: "transport"; id: string; userId: string; expiresAt: number; service: "RIDE" | "DELIVERY"; productId: string; pickup: Place; dropoff: Place; route: RoadRoute; totalCents: number; testMode: boolean; availableDrivers: number; fare?: ReturnType<typeof fareForDistance>; parcel?:ParcelDetails };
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
export async function roadRoute(pickup: Place, dropoff: Place): Promise<RoadRoute> {
  if (!validPlace(pickup) || !validPlace(dropoff)) throw new Error("Select valid pickup and destination addresses.");
  if (haversineKm(pickup,dropoff)<0.05) throw new Error("Pickup and destination must be different.");
  const token = getMapboxToken();
  if (!token) throw new Error("Routing is unavailable. No fare has been issued.");
  const url = new URL(`https://api.mapbox.com/directions/v5/mapbox/driving/${pickup.lng},${pickup.lat};${dropoff.lng},${dropoff.lat}`);
  url.searchParams.set("geometries","geojson");url.searchParams.set("overview","full");url.searchParams.set("access_token",token);
  let res: Response;
  try { res = await fetch(url,{signal:AbortSignal.timeout(12000)}); }
  catch { throw new Error("Road routing is unavailable. Please try again."); }
  if (!res.ok) throw new Error("Road routing is unavailable. Please try again.");
  const data = await res.json();
  const route = data.routes?.[0];
  if (!route || !Number.isFinite(route.distance) || !Number.isFinite(route.duration) || route.distance<=0 || route.duration<=0 || !Array.isArray(route.geometry?.coordinates)) throw new Error("No drivable route was found.");
  const distanceKm=route.distance/1000;
  if (distanceKm>pilotConfig().maxTripKm) throw new Error("This trip is outside the configured service distance.");
  return {distanceKm,durationMin:route.duration/60,geometry:route.geometry};
}
export function transportFare(route: RoadRoute, productId: string, service: "RIDE" | "DELIVERY" = "RIDE") {
  return fareForDistance(route.distanceKm, productId, service).totalCents;
}
export async function nearbyDrivers(pickup: Place, productId?: string, testMode?:boolean) {
  const drivers=await prisma.driver.findMany({where:{approvalStatus:"APPROVED",status:"ONLINE",bookings:{none:{status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}},locationUpdatedAt:{gte:new Date(Date.now()-pilotConfig().locationFreshnessSeconds*1000)},...(productId?{rideProduct:productId}:{})},select:{id:true,currentLat:true,currentLng:true,locationAccuracy:true,locationUpdatedAt:true,user:{select:{documents:{select:expiryDocumentSelect}}}}});
  return drivers.filter(d=>evaluateDriverDocumentExpiry(d.user.documents).canReceiveNewJobs && freshLocation(d) && nearPickup(d,pickup) && (testMode===undefined||withinTransportServiceArea({lat:d.currentLat,lng:d.currentLng},testMode))).map(d=>({id:d.id,currentLat:d.currentLat,currentLng:d.currentLng,locationUpdatedAt:d.locationUpdatedAt,locationAccuracy:d.locationAccuracy}));
}
export async function prepareTransport(userId:string, body:{pickup?:unknown;dropoff?:unknown;service?:unknown;productId?:unknown;pickupInstructions?:unknown;dropoffInstructions?:unknown;parcel?:unknown}):Promise<TransportQuote> {
  if (!validPlace(body.pickup)||!validPlace(body.dropoff)) throw new ValidationError("Choose pickup and destination from the address suggestions.");
  if (!["RIDE","DELIVERY"].includes(String(body.service))) throw new ValidationError("Choose a ride or parcel delivery.");
  const service=body.service as "RIDE"|"DELIVERY";
  const parcel=service==="DELIVERY"?validateParcelDetails(body.parcel):undefined;
  if(service==="RIDE"&&body.parcel!==undefined)throw new ValidationError("Parcel details are only valid for parcel delivery.");
  // Copy only the authorized place fields. Directions form part of the signed
  // review and immutable booking locations, not an unsigned checkout override.
  const pickupInstructions=parcel?.pickupInstructions??optionalString(body,"pickupInstructions",{max:500,label:"Pickup directions"});
  const dropoffInstructions=parcel?.dropoffInstructions??optionalString(body,"dropoffInstructions",{max:500,label:"Destination directions"});
  if([pickupInstructions,dropoffInstructions].some(text=>text&&redactContactDetails(text).redacted))throw new ValidationError("Directions cannot contain private contact details. Use secure chat or the consented parcel contact fields.");
  if(parcel&&[body.pickup.address,body.dropoff.address].some(address=>redactContactDetails(address).redacted))throw new ValidationError("Parcel addresses cannot include contact details. Use the optional contact fields with consent.");
  const pickup:Place={address:body.pickup.address.trim(),lat:body.pickup.lat,lng:body.pickup.lng,...(pickupInstructions?{instructions:pickupInstructions}:{})};
  const dropoff:Place={address:body.dropoff.address.trim(),lat:body.dropoff.lat,lng:body.dropoff.lng,...(dropoffInstructions?{instructions:dropoffInstructions}:{})};
  const productId=service==="DELIVERY"?"go":String(body.productId||"go");
  if (!getRideProduct(productId)) throw new ValidationError("Choose an available vehicle category.");
  const testMode=testTransportMode();
  assertTransportServiceArea({pickup,dropoff,testMode});
  await assertTransportServiceIntake(service);
  const route=await roadRoute(pickup,dropoff);
  const drivers=await nearbyDrivers(pickup,service==="RIDE"?productId:undefined,testMode);
  return {kind:"transport",id:randomUUID(),userId,expiresAt:Date.now()+600000,service,productId,pickup,dropoff,route,totalCents:transportFare(route,productId,service),fare:fareForDistance(route.distanceKm,productId,service),testMode,availableDrivers:drivers.length,...(parcel?{parcel}:{})};
}
export type FareOption = { productId: string; totalCents: number };

/**
 * Every tier priced off the route that was already measured.
 *
 * So a person can see what each ride costs without asking for five quotes and
 * paying Mapbox for five routes. There is nothing estimated about these: the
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

export const signTransport=(quote:TransportQuote)=>signQuote(quote as never);
async function assertTransportServiceIntake(service: "RIDE" | "DELIVERY", tx?: Prisma.TransactionClient) {
  const scopes = [service === "RIDE" ? "RIDE" : "PARCEL"] as const;
  try {
    if (tx) await lockAndAssertServiceIntake(scopes, tx);
    else await assertServiceIntake(scopes);
  } catch (error) { if (error instanceof ServiceIntakeError) throw new ValidationError(error.message); throw error; }
}
export function verifyTransport(token:unknown,userId:string) {
  const quote=verifyQuote(token,userId) as unknown as TransportQuote;
  if (quote.kind!=="transport"||!["RIDE","DELIVERY"].includes(quote.service)||!validPlace(quote.pickup)||!validPlace(quote.dropoff)) throw new ValidationError("Invalid transport quote");
  if(quote.service==="DELIVERY")validateParcelDetails(quote.parcel);
  return quote;
}
export async function confirmTransport(quote:TransportQuote) {
  if (quote.testMode!==testTransportMode()) throw new ValidationError("Payment mode changed. Request a new quote.");
  if(quote.service==="DELIVERY")validateParcelDetails(quote.parcel);
  assertTransportServiceArea({pickup:quote.pickup,dropoff:quote.dropoff,testMode:quote.testMode});
  const id="trip_"+quote.id;
  const existing=await prisma.booking.findUnique({where:{id}});
  if(existing){if(existing.userId!==quote.userId||existing.type!==quote.service||["CANCELLED","COMPLETED"].includes(existing.status))throw new ValidationError("Order closed");return existing;}
  if (!(await nearbyDrivers(quote.pickup,quote.service==="RIDE"?quote.productId:undefined,quote.testMode)).length) throw new ValidationError("No nearby General is available. No request has been created.");
  return prisma.$transaction(async tx=>{
  // A deterministic quote ID alone does not make Prisma's emulated upsert
  // concurrent-safe. Lock this booking key before its first row exists.
  await lockTransportOriginal(tx, quote.id);
  const prior=await tx.booking.findUnique({where:{id}});
  if(prior){if(prior.userId!==quote.userId||prior.type!==quote.service||["CANCELLED","COMPLETED"].includes(prior.status))throw new ValidationError("Order closed");return prior;}
  await assertTransportNotFenced(tx, quote.userId, quote.id);
  await assertTransportServiceIntake(quote.service, tx);
  const otpCode=generateOtp(6);
  let pickupCode:string|null=null;
  if(quote.service==="DELIVERY"){do{pickupCode=generateOtp(6);}while(pickupCode===otpCode);}
  const created=await tx.booking.create({data:{
    id,userId:quote.userId,type:quote.service,total:quote.totalCents/100,totalCents:quote.totalCents,currency:"zar",pickup:quote.pickup,dropoff:quote.dropoff,fulfillment:"delivery",dispatchReady:true,otpCode,pickupCode,
    aiAgentLog:{source:"transport",productId:quote.productId,fare:quote.fare||null,route:quote.route,totalCents:quote.totalCents,transportCents:quote.totalCents,testMode:quote.testMode,approvedAt:new Date().toISOString(),...(quote.parcel?{parcel:quote.parcel}:{})},
  }});
  await markTransportRecoveryBooked(tx, quote.userId, quote.id);
  await recordBookingEvent({bookingId:id,event:"CREATED",actorType:"CUSTOMER",actorId:quote.userId,nextState:"PENDING",metadata:{source:"transport",service:quote.service,productId:quote.productId,totalCents:quote.totalCents}},tx);
  return created;
  });
}

