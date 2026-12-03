import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { enforceShared } from "@/lib/rate-limit-store";
import { only, optionalString, readJsonObject, ValidationError } from "@/lib/validate";

export const runtime="nodejs";
export const dynamic="force-dynamic";
type Context={params:Promise<{id:string}>};

export async function GET(req:Request,{params}:Context){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Sign in to view your feedback.",401);
 const {id}=await params;
 const booking=await prisma.booking.findFirst({where:{id,userId:actor.userId},select:{id:true,status:true}});
 if(!booking)return jsonError("Request not found.",404);
 const event=await prisma.bookingEvent.findFirst({where:{bookingId:id,event:"CUSTOMER_RATED",actorId:actor.userId},select:{metadata:true,createdAt:true}});
 return jsonOk({rating:event?{...(event.metadata as {stars:number;comment?:string}),createdAt:event.createdAt}:null,eligible:booking.status==="COMPLETED"});
}

/** One immutable rating per completed journey, including ambiguous retries. */
export async function POST(req:Request,{params}:Context){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Sign in to rate your journey.",401);
 const limited=await enforceShared(req,"publicRead",actor.userId);if(limited)return limited;
 const {id}=await params;
 try{
  const body=await readJsonObject(req);only(body,["stars","comment"]);
  if(typeof body.stars!=="number"||!Number.isInteger(body.stars)||body.stars<1||body.stars>5)throw new ValidationError("Choose a rating from 1 to 5.");
  const stars=body.stars,comment=optionalString(body,"comment",{max:500,label:"Feedback"})||"";
  const rating=await prisma.$transaction(async tx=>{
   await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id"=${id} FOR UPDATE`;
   const booking=await tx.booking.findUnique({where:{id},select:{userId:true,status:true}});
   if(!booking||booking.userId!==actor.userId)throw new ValidationError("Request not found.");
   if(booking.status!=="COMPLETED")throw new ValidationError("Feedback opens when your journey is complete.");
   const prior=await tx.bookingEvent.findFirst({where:{bookingId:id,event:"CUSTOMER_RATED"},select:{metadata:true,createdAt:true}});
   if(prior){const data=prior.metadata as {stars:number;comment:string};if(data.stars!==stars||data.comment!==comment)throw new ValidationError("Your rating is already recorded. Contact support to discuss the journey.");return {...data,createdAt:prior.createdAt};}
   const event=await tx.bookingEvent.create({data:{bookingId:id,event:"CUSTOMER_RATED",actorType:"CUSTOMER",actorId:actor.userId,previousState:"COMPLETED",nextState:"COMPLETED",metadata:{stars,comment}},select:{createdAt:true}});
   return {stars,comment,createdAt:event.createdAt};
  });
  return jsonOk({rating});
 }catch(e){return jsonError(e instanceof ValidationError?e.message:"Your feedback could not be saved. Retry with the same rating.",e instanceof ValidationError?e.message==="Request not found."?404:400:503);}
}
