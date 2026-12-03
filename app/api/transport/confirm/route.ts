import { TransportConfirmationFencedError } from "@/lib/transport-recovery";
import { hasPayments } from "@/lib/env";
import { resolveIdentity } from "@/lib/auth/identity";
import { confirmTransport, verifyTransport } from "@/lib/transport";
import { jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";
import { CommerceError } from "@/lib/agent-commerce";
import { ValidationError, only, readJsonObject } from "@/lib/validate";
export const runtime="nodejs";
const _post = async (req:Request) => {
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Sign in to request transport.",401);
 const limited=await enforceShared(req,"checkout",actor.userId,"Too many trip confirmations. Wait a moment and check your orders before retrying.");if(limited)return limited;
 if(!hasPayments())return jsonError("Payments are unavailable. No request has been created.",503);
 try{const body=await readJsonObject(req);only(body,["token","confirmed"]);if(body.confirmed!==true)return jsonError("Review and confirm the fare first.",400);const booking=await confirmTransport(verifyTransport(body.token,actor.userId));return jsonOk({bookingId:booking.id,paymentStatus:booking.paymentStatus});}
 catch(e){
  if(e instanceof TransportConfirmationFencedError)return jsonError(e.message,409,{code:"confirmation_resolution_required"});
  if(e instanceof ValidationError||e instanceof CommerceError)return jsonError(e.message,409,{code:"confirmation_rejected"});
  // A lost commit acknowledgement cannot prove no booking was created.
  // Keep its deterministic reference available for authenticated recovery.
  console.error("[transport.confirm]",e instanceof Error?e.name:typeof e);
  return jsonError("We could not verify your original request. Check your orders before starting another trip. Payment is not confirmed here.",503,{code:"confirmation_unknown"});
 }
}

export const POST = observed("/api/transport/confirm", _post);
