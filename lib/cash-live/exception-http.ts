import type { Identity } from "@/lib/auth/identity";
import { only, readJsonObject, requireCents, requireId, requireString, ValidationError } from "@/lib/validate";
import { LiveCashError } from "./policy";
import { cashRecoveryAllowed } from "./release";
import { cashExceptionRoles, cashRefundReasons, type CashExceptionAction, type liveCashService } from "./service";
type Deps={env:Record<string,string|undefined>;release:boolean;identify:(r:Request)=>Promise<Identity|null>;
  limit:(key:string)=>Promise<{shared:boolean;allowed:boolean;retryAfterSeconds:number}>;
  service:Pick<ReturnType<typeof liveCashService>,"exception">};
const json=(b:unknown,status=200,h?:Record<string,string>)=>Response.json(b,{status,headers:{"Cache-Control":"private, no-store",...h}});
const hide=()=>json({error:"Cash exception not found."},404);
export const cashExceptionHandler=(d:Deps)=>async (req:Request)=>{
  if(!cashRecoveryAllowed(d.env,d.release))return hide();
  if(req.headers.get("origin")!=="https://nowww.co.za"||
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")
    return json({error:"Open the NOWWW staff portal to continue."},403);
  try{
    const actor=await d.identify(req);
    if(!actor||actor.mode!=="supabase"||!actor.supabaseId)return hide();
    const b=await readJsonObject(req),key=b.action;
    if(typeof key!=="string"||!Object.prototype.hasOwnProperty.call(cashExceptionRoles,key))
      throw new ValidationError("Choose a cash action.");
    const action=key as CashExceptionAction["action"];
    if(cashExceptionRoles[action]!==actor.role)return hide();
    const id=requireId(b,"bookingId","Order");
    if(b.confirmed!==true)throw new ValidationError("Confirm the physical action.");
    const common=["action","bookingId","confirmed"];
    let input:CashExceptionAction;
    if(action==="report-handover-count"||action==="report-remittance-count"){
      only(b,[...common,"countedCents"]);
      input={action,countedCents:requireCents(b,"countedCents",{min:0,max:100000}),confirmed:true};
    }else if(action==="request-cash-refund"){
      only(b,[...common,"reason"]);
      const reason=cashRefundReasons.find(r=>r===b.reason);
      if(!reason)throw new ValidationError("Choose a refund reason.");
      input={action,reason,confirmed:true};
    }else{
      only(b,[...common,"amountCents","receiptRef"]);
      input={action,amountCents:requireCents(b,"amountCents",{min:0,max:100000}),receiptRef:requireString(b,"receiptRef",{min:3,max:120}),confirmed:true};
    }
    const rate=await d.limit("live-cash:exception:"+actor.userId);
    if(!rate.shared)return json({error:"Cash review is temporarily unavailable."},503);
    if(!rate.allowed)return json({error:"Too many attempts. Try again shortly."},429,{"Retry-After":String(rate.retryAfterSeconds)});
    return json(await d.service.exception(actor,id,input,d.release));
  }catch(error){
    if(error instanceof ValidationError)return json({error:"Check the required cash exception fields."},400);
    if(error instanceof LiveCashError){
      if(["ORDER","ROLE","DISABLED","TERMS","REVIEW_CHANGED"].includes(error.code))return hide();
      return json({error:error.message,code:error.code},409);
    }
    return json({error:"The exception could not be verified. Refresh before trying again."},503);
  }
};
