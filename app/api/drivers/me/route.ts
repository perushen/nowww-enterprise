import { NextResponse } from "next/server";
import { assignedJobForDriver } from "@/lib/driver-view";
import { getErrorMessage } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { enforce } from "@/lib/rate-limit";

import { dispatchVisibility } from "@/lib/dispatch";
import { assertDriverDocumentEligibility, DriverDocumentExpiryError, readDriverDocumentExpiry } from "@/lib/driver-document-expiry";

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
          orderLines: { select: { lineTotalCents: true } },
          vendor: { select: { businessName: true } },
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

  const documentExpiry = await readDriverDocumentExpiry(identity.userId);
  return NextResponse.json({
    driver: {
      ...driver,
      // The jobs this General holds, without payment references or the
      // customer's account (lib/driver-view.ts).
      bookings: driver.bookings.map(assignedJobForDriver),
    },
    // Whether a job offered now could reach this driver, from dispatch's own
    // rule -- so "Online" on their screen cannot quietly mean invisible.
    documentExpiry,
    dispatch: dispatchVisibility({ ...driver, documentExpiry, activeJobs: driver.bookings.length }),
    onboarded: true,
  });
}

export async function PATCH(req: Request) {
 const identity=await resolveIdentity(req);
 if(!identity)return NextResponse.json({error:"Unauthorized"},{status:401});
 if(!requireRole(identity,["DRIVER"]))return NextResponse.json({error:"Drivers only"},{status:403});
 // A General reports every twenty seconds; this is headroom, not a throttle.
 const limited=enforce(req,"telemetry",identity.userId,"Location is being reported too often.");if(limited)return limited;
 try{
  const body=await req.json();
  if(!body||typeof body!=="object")throw new Error("Invalid update");
  const driver=await prisma.driver.findUnique({where:{userId:identity.userId}});
  if(!driver)return NextResponse.json({error:"Driver not found"},{status:404});
  if(body.status && !["ONLINE","OFFLINE"].includes(body.status))throw new Error("Availability must be ONLINE or OFFLINE");
  if(body.status && driver.status==="BUSY")throw new Error("Finish or release your current job first");
  if(body.rideProduct && !["go","comfort","xl","black","moto"].includes(body.rideProduct))throw new Error("Invalid vehicle category");
  if(body.rideProduct && driver.status==="BUSY")throw new Error("Cannot change vehicle category during a job");
  if(body.status==="ONLINE"&&driver.approvalStatus!=="APPROVED")throw new Error(driver.approvalStatus==="SUSPENDED"?"Your General account is suspended. Contact NOWWW support.":"Your General account is awaiting NOWWW approval. You cannot go online yet.");
  // Approval covers a specific vehicle and category. Changing either returns the
  // account to review and takes it offline rather than silently keeping approval.
  const vehicleChanged=typeof body.vehicle==="string"&&body.vehicle.slice(0,100)!==driver.vehicle;
  const categoryChanged=Boolean(body.rideProduct)&&body.rideProduct!==driver.rideProduct;
  const configurationChanged=vehicleChanged||categoryChanged;
  const reReview=(vehicleChanged||categoryChanged)&&driver.approvalStatus==="APPROVED";
  const location=body.currentLat!==undefined||body.currentLng!==undefined;
  if(location && (typeof body.currentLat!=="number"||typeof body.currentLng!=="number"||!Number.isFinite(body.currentLat)||!Number.isFinite(body.currentLng)||Math.abs(body.currentLat)>90||Math.abs(body.currentLng)>180||typeof body.accuracy!=="number"||!Number.isFinite(body.accuracy)||body.accuracy<0||body.accuracy>200))throw new Error("GPS coordinates with accuracy within 200 metres are required");
  if(body.status==="ONLINE"&&!location)throw new Error("A current GPS fix is required to go online");
  const write=(db:Pick<typeof prisma,"driver">)=>db.driver.updateMany({where:{id:driver.id,...(body.status?{status:{not:"BUSY"}}:{}),...(body.status==="ONLINE"?{approvalStatus:"APPROVED" as const}:{})},data:{...(body.status?{status:body.status}:{}),...(location?{currentLat:body.currentLat,currentLng:body.currentLng,locationUpdatedAt:new Date(),locationAccuracy:body.accuracy}:{}),...(typeof body.vehicle==="string"?{vehicle:body.vehicle.slice(0,100)}:{}),...(body.rideProduct?{rideProduct:body.rideProduct}:{}),...(reReview?{approvalStatus:"SUBMITTED" as const,approvalNote:"Vehicle or category changed after approval. Re-review required.",approvalUpdatedAt:new Date(),approvedById:null,status:"OFFLINE" as const}:{})}});
  const result=configurationChanged||body.status==="ONLINE"?await prisma.$transaction(async tx=>{
    // Claiming and changing the car serialize on the same driver row. Read
    // assignments after acquiring it; BUSY alone can be out of sync.
    const locked=await tx.driver.updateMany({where:{id:driver.id,status:driver.status,vehicle:driver.vehicle,rideProduct:driver.rideProduct,approvalStatus:driver.approvalStatus},data:{status:driver.status}});
    if(!locked.count)throw new Error("Driver details changed. Refresh before continuing.");
    const active=await tx.booking.count({where:{driverId:driver.id,status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}});
    if(active||driver.status==="BUSY")throw new Error(configurationChanged?"Finish or release your current job before changing vehicle details or category":"Finish or release your current job first");
    // Operator expiry decisions acquire this same row first. Read the dates
    // only after taking it, so a concurrent review cannot be bypassed.
    if(body.status==="ONLINE")await assertDriverDocumentEligibility(identity.userId,tx);
    return write(tx);
  }):await write(prisma);
  if(!result.count)throw new Error("Driver status changed. Refresh before continuing.");
  return NextResponse.json({ok:true,...(reReview?{approvalStatus:"SUBMITTED",notice:"Your vehicle details changed, so your account is back in review and is now offline."}:{})});
 }catch(e){return NextResponse.json({error:getErrorMessage(e,"That update could not be saved. Refresh and try again."),...(e instanceof DriverDocumentExpiryError?{documentExpiry:e.summary}:{})},{status:e instanceof DriverDocumentExpiryError?e.status:400});}
}
