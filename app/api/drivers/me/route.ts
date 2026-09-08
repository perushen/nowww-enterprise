import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";

import { publicBookingForDriver } from "@/lib/otp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["DRIVER"])) {
    return NextResponse.json({ error: "Drivers only" }, { status: 403 });
  }

  const driver = await prisma.driver.findUnique({
    where: { userId: identity.userId },
    include: {
      user: { select: { name: true, email: true, phone: true } },
      bookings: {
        where: {
          status: { in: ["ASSIGNED", "IN_PROGRESS", "ARRIVED"] },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        include: {
          user: { select: { name: true, phone: true } },
        },
      },
    },
  });

  if (!driver) {
    return NextResponse.json(
      { error: "Complete driver onboarding first", onboarded: false },
      { status: 404 },
    );
  }

  return NextResponse.json({
    driver: {
      ...driver,
      bookings: driver.bookings.map(publicBookingForDriver),
    },
    onboarded: true,
  });
}

export async function PATCH(req: Request) {
 const identity=await resolveIdentity(req);
 if(!identity)return NextResponse.json({error:"Unauthorized"},{status:401});
 if(!requireRole(identity,["DRIVER"]))return NextResponse.json({error:"Drivers only"},{status:403});
 try{
  const body=await req.json();
  if(!body||typeof body!=="object")throw new Error("Invalid update");
  const driver=await prisma.driver.findUnique({where:{userId:identity.userId}});
  if(!driver)return NextResponse.json({error:"Driver not found"},{status:404});
  if(body.status && !["ONLINE","OFFLINE"].includes(body.status))throw new Error("Availability must be ONLINE or OFFLINE");
  if(body.status && driver.status==="BUSY")throw new Error("Finish or release your current job first");
  if(body.rideProduct && !["go","comfort","xl","black","moto"].includes(body.rideProduct))throw new Error("Invalid vehicle category");
  if(body.rideProduct && driver.status==="BUSY")throw new Error("Cannot change vehicle category during a job");
  const location=body.currentLat!==undefined||body.currentLng!==undefined;
  if(location && (typeof body.currentLat!=="number"||typeof body.currentLng!=="number"||!Number.isFinite(body.currentLat)||!Number.isFinite(body.currentLng)||Math.abs(body.currentLat)>90||Math.abs(body.currentLng)>180||typeof body.accuracy!=="number"||!Number.isFinite(body.accuracy)||body.accuracy<0||body.accuracy>200))throw new Error("GPS coordinates with accuracy within 200 metres are required");
  if(body.status==="ONLINE"&&!location)throw new Error("A current GPS fix is required to go online");
  const result=await prisma.driver.updateMany({where:{id:driver.id,...(body.status?{status:{not:"BUSY"}}:{})},data:{...(body.status?{status:body.status}:{}),...(location?{currentLat:body.currentLat,currentLng:body.currentLng,locationUpdatedAt:new Date(),locationAccuracy:body.accuracy}:{}),...(typeof body.vehicle==="string"?{vehicle:body.vehicle.slice(0,100)}:{}),...(body.rideProduct?{rideProduct:body.rideProduct}:{})}});
  if(!result.count)throw new Error("Driver status changed. Refresh before continuing.");
  return NextResponse.json({ok:true});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Update failed"},{status:400});}
}
