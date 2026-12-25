import {isDirectOrderJson,matchesCustomerBooking} from "./customer-order-status";

export type ConfirmationKind="commerce"|"transport";
type StorageLike=Pick<Storage,"getItem"|"setItem"|"removeItem">;
type Exclusive=<T>(key:string,action:()=>T|Promise<T>)=>Promise<T>;
export type ConfirmationContext={key:string;owner:string;kind:ConfirmationKind;origin:string;storage:StorageLike;exclusive:Exclusive;isCurrent:()=>boolean};
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[a-zA-Z0-9_-]{1,160}$/.test(id);
const unavailable=()=>new Error("Original request needs checking. No new confirmation has been sent.");
export function confirmationRecoveryKey(owner:string,kind:ConfirmationKind){
 if(!owner)throw unavailable();
 return (kind==="commerce"?"noah-order-recovery:":"nowww-transport-recovery:")+owner;
}
function check(ctx:ConfirmationContext){
 if(!ctx.isCurrent()||ctx.key!==confirmationRecoveryKey(ctx.owner,ctx.kind))throw unavailable();
}
export function readConfirmation(ctx:ConfirmationContext):string|null{
 check(ctx);
 const raw=ctx.storage.getItem(ctx.key);
 if(raw===null)return null;
 const saved=JSON.parse(raw);
 if(!saved||typeof saved!=="object"||Array.isArray(saved)||Object.keys(saved).length!==1||!validId(saved.quoteId))throw unavailable();
 return saved.quoteId;
}
export async function reserveConfirmation(ctx:ConfirmationContext,quoteId:string){
 if(!validId(quoteId))throw unavailable();
 return ctx.exclusive(ctx.key,()=>{
  check(ctx);
  if(readConfirmation(ctx)!==null)throw unavailable();
  const value=JSON.stringify({quoteId});
  try{ctx.storage.setItem(ctx.key,value);if(ctx.storage.getItem(ctx.key)!==value)throw unavailable();}
  catch{throw new Error("Checkout has not started: this browser could not save a recovery reference. Enable browser storage and reload before trying again.");}
  check(ctx);
 });
}
async function clearExact(ctx:ConfirmationContext,quoteId:string){
 return ctx.exclusive(ctx.key,()=>{
  check(ctx);
  if(readConfirmation(ctx)!==quoteId)throw unavailable();
  ctx.storage.removeItem(ctx.key);
  if(ctx.storage.getItem(ctx.key)!==null)throw unavailable();
 });
}
/** Only use for the initial, direct pre-write rejection, never a recovery read or unknown result. */
export function definiteInitialRejection(response:Pick<Response,"status"|"redirected"|"url"|"headers">,expectedUrl:string,data?:unknown){
 const rejection=response.status===409&&!!data&&typeof data==="object"&&(data as {code?:unknown}).code==="confirmation_rejected";
 return ([400,401].includes(response.status)||rejection)&&response.redirected===false&&response.url===expectedUrl&&response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()==="application/json";
}
export async function releaseRejectedConfirmation(ctx:ConfirmationContext,quoteId:string){await clearExact(ctx,quoteId);}
export async function recoverConfirmation(ctx:ConfirmationContext,quoteId:string,fetcher:(path:string,init:RequestInit)=>Promise<Response>){
 if(!validId(quoteId)||readConfirmation(ctx)!==quoteId)throw unavailable();
 const id=(ctx.kind==="commerce"?"noah_":"trip_")+quoteId;
 const path="/api/bookings/"+encodeURIComponent(id)+"?scope=self";
 const response=await fetcher(path,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
 const data:unknown=await response.json();check(ctx);
 if(!isDirectOrderJson(response,new URL(path,ctx.origin).href)||!matchesCustomerBooking(data,id,ctx.owner)||
   typeof (data as {authSubject?:unknown}).authSubject!=="string"||!(data as {authSubject:string}).authSubject)throw unavailable();
 const row=(data as {booking:{type:string}}).booking;
 if(ctx.kind==="transport"&&!["RIDE","DELIVERY"].includes(row.type))throw unavailable();
 await clearExact(ctx,quoteId);
 check(ctx);
 return id;
}
