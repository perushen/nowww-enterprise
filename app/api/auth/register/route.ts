import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasSupabase } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";
import { validSouthAfricanPhone } from "@/lib/auth/profile-validation";
import { SERVICE_TYPES } from "@/lib/service-types";
import { readVehicleIdentity, vehicleChanged } from "@/lib/vehicle";

import { enforceShared } from "@/lib/rate-limit-store";
import type { Prisma, Role, ServiceType } from "@prisma/client";
export const runtime="nodejs";
export async function POST(req:Request){
 // Anonymous, so counted by forwarded address. Sign-up sends verification mail
 // to an address the caller chose, and that is worth flooding.
 const limited=await enforceShared(req,"auth",null,"Too many sign-up attempts. Wait a few minutes and try again.");if(limited)return limited;
 // Fail closed before touching account data when the auth service is unconfigured.
 if(!hasSupabase()&&!isLocalDemoAllowed())return NextResponse.json({error:"Authentication unavailable"},{status:503});
 let body;try{body=await req.json();}catch{return NextResponse.json({error:"Invalid JSON"},{status:400});}
 const text=(v:unknown,max=100)=>typeof v==="string"?v.trim().slice(0,max):"";
 const email=text(body?.email,254).toLowerCase(),name=text(body?.name),phone=text(body?.phone,30).replace(/[ ()-]/g,""),city=text(body?.city);
 const role=body?.role||"USER";
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||name.length<2||!validSouthAfricanPhone(phone)||city.length<2||!["USER","VENDOR","DRIVER"].includes(role))return NextResponse.json({error:"Enter a name, valid email, South African phone (+27), city and account type"},{status:400});
 const businessName=text(body.businessName),vehicle=text(body.vehicle);
 if(role==="VENDOR"&&!businessName||role==="DRIVER"&&!vehicle)return NextResponse.json({error:"Business or vehicle details are required"},{status:400});
 const services=body.services||["GROCERY","DELIVERY"];
 if(!Array.isArray(services)||services.length>10||services.some((s:unknown)=>typeof s!=="string"||!SERVICE_TYPES.includes(s as ServiceType)))return NextResponse.json({error:"Invalid service selection"},{status:400});
 const onboarding=body.onboarding;
 if(onboarding&&(!onboarding||typeof onboarding!=="object"||Array.isArray(onboarding)||JSON.stringify(onboarding).length>6000))return NextResponse.json({error:"Invalid onboarding details"},{status:400});
 const rideProduct=body.rideProduct||onboarding?.vehicleType||"go";
 if(!["go","comfort","xl","black","moto"].includes(rideProduct))return NextResponse.json({error:"Invalid vehicle category"},{status:400});
 try{
 let supabaseId:string|undefined;
 if(hasSupabase()){
   const supabase=await createClient();const {data:current}=await supabase.auth.getUser();
   if(current.user){
     if(!current.user.email_confirmed_at||current.user.email?.toLowerCase()!==email)return NextResponse.json({error:"Use the email of your signed-in account"},{status:403});
     supabaseId=current.user.id;
   }else{
     if(typeof body.password!=="string"||body.password.length<8)return NextResponse.json({error:"Use a password of at least 8 characters, or sign in first"},{status:400});
     const next=role==="DRIVER"?"/onboard/driver":role==="VENDOR"?"/onboard/merchant":"/onboard/customer";
     const origin=new URL(req.url).origin;
     const {data,error}=await supabase.auth.signUp({email,password:body.password,options:{data:{full_name:name},emailRedirectTo:origin+"/api/auth/callback?next="+encodeURIComponent(next)}});
     if(error)return NextResponse.json({error:"Registration could not be completed. Try signing in."},{status:400});
     if(!data.session||!data.user?.email_confirmed_at)return NextResponse.json({ok:true,requiresEmailVerification:true,onboarded:false},{status:202});
     supabaseId=data.user.id;
   }
 }
 const result=await prisma.$transaction(async tx=>{
   await tx.$queryRaw`SELECT "id" FROM "User" WHERE "email" = ${email} FOR UPDATE`;
   const existing=await tx.user.findUnique({where:{email}});
   if(existing&&(!supabaseId||existing.supabaseId!==supabaseId||(existing.role!=="USER"&&existing.role!==role)))throw new Error("Account exists; use the original sign-in method and account type");
   const now=new Date().toISOString();
   const previous=existing?.address&&typeof existing.address==="object"&&!Array.isArray(existing.address)?existing.address:{};
   // Supplied checklists are declarations, never approval or identity verification.
   const address={...previous,city,profileCompletedAt:now,onboarding:{declarations:onboarding||{},submittedAt:now}} as Prisma.InputJsonObject;
   const user=existing?await tx.user.update({where:{id:existing.id,supabaseId,role:existing.role},data:{name,phone,role:role as Role,address}}):await tx.user.create({data:{email,name,phone,role:role as Role,supabaseId,address}});
   let vendor=null,driver=null;
   // Onboarding is a submission, never an approval. Changing what an approved
   // actor is approved for returns them to review instead of keeping approval.
   const reReview={approvalStatus:"SUBMITTED" as const,approvalNote:"Onboarding details changed after approval. Re-review required.",approvalUpdatedAt:new Date(),approvedById:null};
   if(role==="VENDOR"){
     const current=await tx.vendor.findUnique({where:{userId:user.id}});
     const servicesChanged=Boolean(current)&&JSON.stringify([...current!.services].sort())!==JSON.stringify([...services].sort());
     vendor=await tx.vendor.upsert({where:{userId:user.id},update:{businessName,services:services as ServiceType[],...(servicesChanged&&current!.approvalStatus==="APPROVED"?reReview:{})},create:{userId:user.id,businessName,services:services as ServiceType[]}});
   }
   if(role==="DRIVER"){
     // Both onboarding and acceptance serialize on the driver row. Availability
     // can be out of sync; assignments decide whether this car may be changed.
     await tx.$queryRaw`SELECT "id" FROM "Driver" WHERE "userId" = ${user.id} FOR UPDATE`;
     const current=await tx.driver.findUnique({where:{userId:user.id}});
     if(current&&(current.status==="BUSY"||await tx.booking.count({where:{driverId:current.id,status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}})))throw new Error("Finish your active job before updating onboarding");
     // The registration and the rest of the car, as fields. Onboarding has always
     // sent these; they were being folded into the `vehicle` display string and
     // filed in a JSON blob on the User row, where no query reaches them.
     const identity=readVehicleIdentity(onboarding);
     // A different car is a change to what this driver was approved for, so a
     // new plate returns them to review exactly as a new category does. Before
     // this, someone approved on one car could swap the registration and stay
     // approved, because only the display string was compared.
     const changed=Boolean(current)&&(current!.vehicle!==vehicle||current!.rideProduct!==rideProduct||vehicleChanged(current!,identity));
     driver=await tx.driver.upsert({where:{userId:user.id},update:{vehicle,rideProduct,...identity,...(changed&&current!.approvalStatus==="APPROVED"?{...reReview,status:"OFFLINE" as const}:{})},create:{userId:user.id,vehicle,rideProduct,...identity,status:"OFFLINE"}});
   }
   return {user,vendor,driver};
 });
 return NextResponse.json({ok:true,...result,onboarded:true},{status:201});
 }catch(e){return NextResponse.json({error:(e as {code?:string}).code==="P2002"?"An account already uses those contact details":"Could not finish onboarding. Check your account details and try again."},{status:409});}
}
