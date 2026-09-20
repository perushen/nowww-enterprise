import { resolveIdentity } from "@/lib/auth/identity";
import { prepareTransport, signTransport } from "@/lib/transport";
import { jsonError,jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { observed } from "@/lib/observed-route";
export const runtime="nodejs";
const _post = async (req:Request) => {
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Sign in to get a confirmed quote.",401);
 // Every quote is a billed Mapbox route.
 const limited=enforce(req,"routing",actor.userId,"You have requested a lot of fares. Wait a moment and try again.");if(limited)return limited;
 try{const body=await req.json();const quote=await prepareTransport(actor.userId,body);return jsonOk({quote,token:signTransport(quote)});}
 catch(e){return jsonError(e instanceof Error?e.message:"Quote unavailable",400);}
}

export const POST = observed("/api/transport/quote", _post);
