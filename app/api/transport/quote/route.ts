import { resolveIdentity } from "@/lib/auth/identity";
import { prepareTransport, signTransport } from "@/lib/transport";
import { jsonError,jsonOk } from "@/lib/api";
export const runtime="nodejs";
export async function POST(req:Request){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Sign in to get a confirmed quote.",401);
 try{const body=await req.json();const quote=await prepareTransport(actor.userId,body);return jsonOk({quote,token:signTransport(quote)});}
 catch(e){return jsonError(e instanceof Error?e.message:"Quote unavailable",400);}
}
