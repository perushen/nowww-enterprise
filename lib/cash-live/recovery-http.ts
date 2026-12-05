import type { Identity } from "@/lib/auth/identity";
import { only, readJsonObject, requireId, ValidationError } from "@/lib/validate";
import { LiveCashError } from "./policy";
import { cashRecoveryAllowed } from "./release";
import { recoveryRoles, returnReasons, type CashRecoveryAction, type liveCashService } from "./service";

type Deps={
  env:Record<string,string|undefined>; release:boolean; identify:(req:Request)=>Promise<Identity|null>;
  limit:(key:string)=>Promise<{shared:boolean;allowed:boolean;retryAfterSeconds:number}>;
  service:Pick<ReturnType<typeof liveCashService>,"recover">;
};
const json=(b:unknown,status=200,extra?:Record<string,string>)=>
  Response.json(b,{status,headers:{"Cache-Control":"private, no-store",...extra}});
const missing=()=>json({error:"Cash return not found."},404);
export const cashRecoveryHandler=(d:Deps)=>async (request:Request)=>{
  if(!cashRecoveryAllowed(d.env,d.release))return missing();
  if(request.headers.get("origin")!=="https://nowww.co.za"||
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")
    return json({error:"Open the NOWWW staff portal to continue."},403);
  try{
    const who=await d.identify(request);
    if(!who||who.mode!=="supabase"||!who.supabaseId)return missing();
    const b=await readJsonObject(request);
    const kind=b.action;
    if(kind!=="request-return"&&kind!=="receive-return"&&kind!=="close-return")
      throw new ValidationError("Choose a return action.");
    if(recoveryRoles[kind]!==who.role)return missing();
    only(b,kind==="request-return"?["action","bookingId","reason","confirmed"]:["action","bookingId","confirmed"]);
    const id=requireId(b,"bookingId","Order");
    if(b.confirmed!==true)throw new ValidationError("Confirm the physical action.");
    let input:CashRecoveryAction;
    if(kind==="request-return"){
      const reason=returnReasons.find(r=>r===b.reason);
      if(!reason)throw new ValidationError("Choose a return reason.");
      input={action:kind,reason,confirmed:true};
    }else input={action:kind,confirmed:true};
    const rate=await d.limit("live-cash:return:"+who.userId);
    if(!rate.shared)return json({error:"Cash recovery is temporarily unavailable."},503);
    if(!rate.allowed)return json({error:"Too many attempts. Try again shortly."},429,{"Retry-After":String(rate.retryAfterSeconds)});
    return json(await d.service.recover(who,id,input,d.release));
  }catch(error){
    if(error instanceof ValidationError)return json({error:"Check the required return fields."},400);
    if(error instanceof LiveCashError){
      if(["ORDER","ROLE","TERMS","DISABLED","REVIEW_CHANGED"].includes(error.code))return missing();
      return json({error:error.message,code:error.code},409);
    }
    return json({error:"The return could not be verified. Refresh its status before trying again."},503);
  }
};
