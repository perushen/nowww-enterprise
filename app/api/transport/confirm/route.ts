import { hasPayments } from "@/lib/env";
import { resolveIdentity } from "@/lib/auth/identity";
import { confirmTransport, verifyTransport, TransportConfirmationRejected } from "@/lib/transport";
import { CommerceError } from "@/lib/agent-commerce";
import { jsonError, jsonOk } from "@/lib/api";
import { getErrorReason, logEvent } from "@/lib/observability";
import { observed } from "@/lib/observed-route";
export const runtime="nodejs";
const _post = async (req:Request,_context:unknown,requestId:string) => {
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Sign in to request transport.",401);
 if(!hasPayments())return jsonError("Payments are unavailable. No request has been created.",503);
 try{const body=await req.json();if(body?.confirmed!==true)return jsonError("Review and confirm the fare first.",400);const booking=await confirmTransport(verifyTransport(body.token,actor.userId));return jsonOk({bookingId:booking.id,paymentStatus:booking.paymentStatus});}
 catch(e){if(e instanceof TransportConfirmationRejected||e instanceof CommerceError)return jsonError(e.message,409,{code:"confirmation_rejected"});logEvent("error","transport_confirm_failed",{requestId,route:"/api/transport/confirm",reason:getErrorReason(e)});return jsonError("We could not verify the original request. Check Orders before trying again. Payment is not confirmed here.",503,{code:"confirmation_unknown"});}
}

export const POST = observed("/api/transport/confirm", _post);
