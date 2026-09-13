import { hasPayments } from "@/lib/env";
import { resolveIdentity } from "@/lib/auth/identity";
import { confirmTransport, verifyTransport } from "@/lib/transport";
import { jsonError,jsonOk } from "@/lib/api";
export const runtime="nodejs";
export async function POST(req:Request){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Sign in to request transport.",401);
 if(!hasPayments())return jsonError("Payments are unavailable. No request has been created.",503);
 try{const body=await req.json();if(body?.confirmed!==true)return jsonError("Review and confirm the fare first.",400);const booking=await confirmTransport(verifyTransport(body.token,actor.userId));return jsonOk({bookingId:booking.id,paymentStatus:booking.paymentStatus});}
 catch(e){return jsonError(e instanceof Error?e.message:"Request unavailable",409);}
}
