import type { Identity } from "@/lib/auth/identity";
import { checkoutSpendLimit } from "@/lib/checkout-spend-limit";
import { CommerceError } from "@/lib/agent-commerce";
import { only, readJsonObject, requireCents, requireString, ValidationError } from "@/lib/validate";
import { LiveCashError } from "./policy";
import { isCashCustomer } from "./customer-http";
import type { cashQuoteService } from "./quote";
import { cashIntakeAllowed } from "./release";
type Deps={
  env:Record<string,string|undefined>; release:boolean; identify:(req:Request)=>Promise<Identity|null>;
  limit:(key:string)=>Promise<{shared:boolean;allowed:boolean;retryAfterSeconds:number}>;
  service:ReturnType<typeof cashQuoteService>;
};
const response=(body:unknown,status=200,headers?:Record<string,string>)=>
  Response.json(body,{status,headers:{"Cache-Control":"private, no-store",...headers}});
const hidden=()=>response({error:"Cash delivery is not available."},404);
export const cashQuoteHandler=(d:Deps)=>async (req:Request)=>{
  if(!cashIntakeAllowed(d.env,d.release))return hidden();
  if(req.headers.get("origin")!=="https://nowww.co.za"||
     req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")
    return response({error:"Open NOWWW checkout to continue."},403);
  try{
    const actor=await d.identify(req);
    if(!actor)return response({error:"Sign in to NOWWW."},401);
    if(!isCashCustomer(d.env,actor))return hidden();
    const body=await readJsonObject(req),action=body.action;
    if(action!=="quote"&&action!=="confirm")throw new ValidationError("Choose a checkout action.");
    const t=await d.limit("live-cash:quote:"+action+":"+actor.userId);
    if(!t.shared)return response({error:"Cash checkout is temporarily unavailable."},503);
    if(!t.allowed)return response({error:"Too many requests. Try again shortly."},429,{"Retry-After":String(t.retryAfterSeconds)});
    if(action==="quote"){
      only(body,["action","items","destination","spendLimit"]);
      return response(await d.service.quote(actor,body.items,body.destination,checkoutSpendLimit(body.spendLimit)));
    }
    only(body,["action","token","totalCents","confirmed"]);
    if(body.confirmed!==true)throw new ValidationError("Confirm the exact cash due on delivery.");
    return response(await d.service.confirm(actor,{token:requireString(body,"token",{max:32000}),
      totalCents:requireCents(body,"totalCents",{min:1,max:100000}),confirmed:true}));
  }catch(e){
    if(e instanceof CommerceError||e instanceof ValidationError)return response({error:e.message},400);
    if(e instanceof LiveCashError){
      if(["DISABLED","TERMS","ROLE"].includes(e.code))return hidden();
      return response({error:e.message},409);
    }
    return response({error:"The cash request could not be verified. Refresh before trying again."},503);
  }
};
