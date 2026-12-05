import type { Identity } from "@/lib/auth/identity";
import { cashIntakeAllowed, cashRecoveryAllowed } from "./release";
import { LiveCashError } from "./policy";
import type { cashStaffView } from "./staff-view";
type Dependencies={
  env:Record<string,string|undefined>;release:boolean;
  identity:(request:Request)=>Promise<Identity|null>;
  view:ReturnType<typeof cashStaffView>;
};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store","Vary":"Cookie, Authorization"}});
const hidden=()=>json({error:"Cash staff queue not found."},404);
export const staffReadHandler=(d:Dependencies)=>async (req:Request)=>{
  if((!cashIntakeAllowed(d.env,d.release)&&!cashRecoveryAllowed(d.env,d.release))||req.headers.get("sec-fetch-site")==="cross-site")return hidden();
  try{
    const actor=await d.identity(req);
    if(!actor||actor.mode!=="supabase"||!actor.supabaseId||!["VENDOR","DRIVER","ADMIN"].includes(actor.role))return hidden();
    return json(await d.view(actor));
  }catch(e){
    if(e instanceof LiveCashError)return hidden();
    return json({error:"Cash orders could not be checked. Refresh before acting."},503);
  }
};
