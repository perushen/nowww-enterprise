import { hasPayments } from "@/lib/env";
import { resolveIdentity } from "@/lib/auth/identity";
import { confirmTransport, verifyTransport } from "@/lib/transport";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
export const runtime="nodejs";
const _post = async (req:Request) => {
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Sign in to request transport.",401);
 if(!hasPayments())return jsonError("Payments are unavailable. No request has been created.",503);
 try{const body=await req.json();if(body?.confirmed!==true)return jsonError("Review and confirm the fare first.",400);const booking=await confirmTransport(verifyTransport(body.token,actor.userId));return jsonOk({bookingId:booking.id,paymentStatus:booking.paymentStatus});}
 catch(e){return jsonError(getErrorMessage(e,"We could not create that request. Nothing has been charged."),409);}
}

export const POST = observed("/api/transport/confirm", _post);
