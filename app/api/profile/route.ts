import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { validSouthAfricanPhone, profileComplete } from "@/lib/auth/profile-validation";
import { Prisma } from "@prisma/client";
export const runtime="nodejs";
export async function GET(req:Request){
  const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);
  const user=await prisma.user.findUnique({where:{id:actor.userId},select:{id:true,email:true,name:true,phone:true,role:true,address:true}});
  return user?jsonOk({user,onboarded:profileComplete(user)}):jsonError("Profile not found",404);
}
export async function PATCH(req:Request){
  const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);
  let body;try{body=await req.json();}catch{return jsonError("Invalid JSON",400);}
  if(!body||typeof body!=="object"||Array.isArray(body))return jsonError("Invalid profile",400);
  if(Object.keys(body).some(k=>!["name","phone","city","marketing"].includes(k)))return jsonError("Only profile details can be changed here",400);
  const name=typeof body.name==="string"?body.name.trim():"";
  const phone=typeof body.phone==="string"?body.phone.replace(/[ ()-]/g,""):"";
  const city=typeof body.city==="string"?body.city.trim():"";
  if(name.length<2||name.length>100||!validSouthAfricanPhone(phone)||city.length<2||city.length>100||typeof body.marketing!=="boolean")return jsonError("Enter your name, South African phone (+27), city and communication preference",400);
  try{
    const user=await prisma.$transaction(async tx=>{
    // Read and merge under the row lock. Otherwise a concurrent profile save
    // can restore an older merchant pin after the owner moved and reviewed it.
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "User" WHERE "id" = ${actor.userId} FOR UPDATE`);
    const current=await tx.user.findUnique({where:{id:actor.userId}});if(!current)return null;
    const address=(current.address&&typeof current.address==="object"&&!Array.isArray(current.address)?current.address:{}) as Prisma.InputJsonObject;
    return tx.user.update({where:{id:actor.userId},data:{name,phone,address:{...address,city,marketing:body.marketing,profileCompletedAt:new Date().toISOString()}},select:{id:true,email:true,name:true,phone:true,role:true,address:true}});
    });
    if(!user)return jsonError("Profile not found",404);
    return jsonOk({user,onboarded:true});
  }catch(e){return jsonError((e as {code?:string}).code==="P2002"?"That phone number is already in use":"Could not save your profile",409);}
}

