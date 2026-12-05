import { resolveIdentity } from "@/lib/auth/identity";
import { fareOptions, PassengerRidesPaused, prepareTransport, signTransport } from "@/lib/transport";
import { jsonError,jsonOk } from "@/lib/api";

import { enforceShared } from "@/lib/rate-limit-store";
import { observed } from "@/lib/observed-route";
import { ValidationError, only, readJsonObject } from "@/lib/validate";
import { getErrorReason, logEvent } from "@/lib/observability";
export const runtime="nodejs";
const _post = async (req:Request, _context:unknown, requestId:string) => {
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Sign in to get a confirmed quote.",401);
 // Every quote is a billed Mapbox route.
 const limited=await enforceShared(req,"routing",actor.userId,"You have requested a lot of fares. Wait a moment and try again.");if(limited)return limited;
 try{
   const body=await readJsonObject(req);
   only(body,["pickup","dropoff","service","productId"]);
   const quote=await prepareTransport(actor.userId,body);
   // Beside the quote, never inside it: the signed payload is what decides how
   // much money moves, and these are for showing what the other tiers cost on
   // the route that was just measured. No extra routing call is made.
   return jsonOk({quote,token:signTransport(quote),options:fareOptions(quote.route.distanceKm,quote.service)});
 }
 catch(e){
   // Only a message written for a person is shown to one. This used to return
   // e.message for anything, so a null body answered an anonymous caller with
   // "Cannot read properties of null (reading 'pickup')", and a routing or
   // database failure would have answered with its own internals. The reason
   // still reaches the log, with the request id, via the observed() wrapper.
   if (e instanceof PassengerRidesPaused) return jsonError(e.message,503);
   if (e instanceof ValidationError) return jsonError(e.message,400);
   logEvent("error","transport_quote_failed",{requestId,route:"/api/transport/quote",reason:getErrorReason(e)});
   return jsonError("We could not price that trip. Try again in a moment.",400);
 }
}

export const POST = observed("/api/transport/quote", _post);
