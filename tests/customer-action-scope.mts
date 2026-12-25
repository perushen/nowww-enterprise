import assert from "node:assert/strict";
import test from "node:test";
import { syntheticLivePayment } from "./support/verified-live-payment";
Object.assign(process.env,{NODE_ENV:"test",NEXT_PUBLIC_SUPABASE_URL:"https://project.supabase.invalid",NEXT_PUBLIC_SUPABASE_ANON_KEY:"synthetic"});
delete process.env.VERCEL_ENV;
type Row=Record<string,unknown>;
const base={id:"order",userId:"local-A",type:"GROCERY",status:"PENDING",paymentStatus:"UNPAID",merchantStatus:"PENDING",fulfillment:"delivery",vendorId:"vendor",driverId:null,creditAppliedCents:0,stripeSessionId:null,stripePaymentIntentId:"hidden-provider",otpCode:"111111",pickupCode:"222222",otpVerified:false,pickupVerified:false,lifecycleUpdatedAt:new Date("2026-12-23T00:00:00Z"),dispatchReady:false};
let row:Row;let writes=0,notice=0,events=0,adminChecks=0;let changedBeforeWrite:Row|null=null;let changedAfterWrite:Row|null=null;let notifyFails=false;let held=false;
const accounts=[{id:"local-A",supabaseId:"A",role:"USER"},{id:"local-B",supabaseId:"B",role:"ADMIN"}].map(a=>({...a,email:a.id+"@example.invalid",name:a.id,phone:""}));
function reset(over:Row={}){const proof=over.paymentStatus==="PAID"?syntheticLivePayment("order",10000,String(over.status??base.status)):{};row={...base,...proof,...over};writes=notice=events=adminChecks=0;changedBeforeWrite=changedAfterWrite=null;notifyFails=false;held=false}
reset();
const exact=(where:Row)=>Object.entries(where).every(([key,value])=>key==="paymentEvents"?!held:value&&typeof value==="object"&&"equals" in value?JSON.stringify(row[key])===JSON.stringify(value.equals):value&&typeof value==="object"&&"lte" in value?(row[key] instanceof Date && value.lte instanceof Date && (row[key] as Date).getTime()<=value.lte.getTime()):row[key]===value);
const prisma={user:{findFirst:async({where}:{where:Row})=>accounts.find(a=>a.supabaseId===where.supabaseId)||null},paymentEvent:{findFirst:async()=>held?{id:"hold"}:null},booking:{
 findUnique:async()=>structuredClone(row),
 updateMany:async({where,data}:{where:Row,data:Row})=>{if(changedBeforeWrite){Object.assign(row,changedBeforeWrite);changedBeforeWrite=null}if(!exact(where))return {count:0};writes++;Object.assign(row,data);if(changedAfterWrite){Object.assign(row,changedAfterWrite);changedAfterWrite=null}return {count:1}}
},driver:{update:async()=>({}),findUnique:async()=>null},bookingEvent:{create:async({data}:Row)=>{events++;return data}},notification:{create:async({data}:Row)=>data},$queryRaw:async()=>[{count:1,windowEnd:new Date(Date.now()+60000)}],$executeRaw:async()=>0,$transaction:async(fn:(tx:unknown)=>Promise<unknown>):Promise<unknown>=>fn(prisma)};
Object.assign(globalThis,{prisma,supabaseAuth:{fromCookies:async()=>null,fromToken:async(token:string)=>{const id=token==="header.A.signature"?"A":token==="header.B.signature"?"B":null;return id?{id,email:"synthetic@example.invalid",emailConfirmed:true}:null}},customerActionFixtures:{admin:()=>{adminChecks++;return {ok:true,reason:"allowlist"}},notification:()=>{notice++;if(notifyFails)throw Error("synthetic notification failure")}}});
const cancel=await import("../app/api/bookings/[id]/cancel/route");
const otp=await import("../app/api/bookings/[id]/otp/route");
function post(action:"cancel"|"otp",actor="A",body:Row=action==="otp"?{action:"resend",stage:"delivery"}:{},query="?scope=self",id="order"){
 const path="/api/bookings/"+id+"/"+action+query;
 return (action==="otp"?otp:cancel).POST(new Request("https://nowww.invalid"+path,{method:"POST",headers:{authorization:"Bearer header."+actor+".signature","x-nowww-auth-mode":"bearer","content-type":"application/json"},body:JSON.stringify(body)}),{params:Promise.resolve({id})});
}
test("explicit self cancellation cannot inherit an ambient operator session or an operator role",async()=>{
 reset({merchantStatus:"READY"});
 assert.equal((await post("cancel")).status,409);assert.equal(adminChecks,0);assert.equal(writes,0);
 reset();assert.equal((await post("cancel","B")).status,404);assert.equal(writes,0);assert.equal(adminChecks,0);
});
test("self cancellation emits the exact owner/subject and cancelled status, removes all codes and provider fields, retry does not repeat effects",async()=>{
 reset();const r=await post("cancel");assert.equal(r.status,200);assert.match(r.headers.get("cache-control")||"",/private.*no-store/);
 const p=await r.json();assert.equal(p.scope,"self");assert.equal(p.ownerId,"local-A");assert.equal(p.authSubject,"A");assert.deepEqual(p.booking,{id:"order",userId:"local-A",status:"CANCELLED",paymentStatus:"UNPAID",otpCode:null,pickupCode:null,canConfirmCollection:false});assert.equal(writes,1);assert.equal(events,1);
 const before=notice;const retry=await post("cancel");assert.equal(retry.status,200);assert.equal(notice,before);assert.equal(writes,1);
});
test("self cancellation never reports a foreign or stale post-write read as success",async()=>{
 reset();changedAfterWrite={userId:"local-B"};assert.equal((await post("cancel")).status,409);
 reset();changedAfterWrite={status:"PENDING"};assert.equal((await post("cancel")).status,409);
 reset({id:"other"});assert.equal((await post("cancel")).status,404);assert.equal(writes,0);
});
test("self cancellation is verified even if ancillary notification fails, and a paid cancelled retry does not claim refund settled",async()=>{
 reset();notifyFails=true;assert.equal((await post("cancel")).status,200);
 reset({status:"CANCELLED",paymentStatus:"PAID"});const r=await post("cancel");assert.equal(r.status,200);assert.match((await r.json()).message,/refund/i);assert.equal(writes,0);assert.equal(notice,0);
});
test("self OTP refuses foreign accounts, collection, unpaid, completed, unknown and vendor pickup stage",async()=>{
 for(const over of [{fulfillment:"collection"},{paymentStatus:"UNPAID"},{status:"COMPLETED"},{fulfillment:"unknown"},{otpVerified:true}]){
  reset({paymentStatus:"PAID",...over});assert.ok([403,409].includes((await post("otp")).status),JSON.stringify(over));assert.equal(writes,0)
 }
 reset({paymentStatus:"PAID"});assert.equal((await post("otp","B")).status,404);assert.equal(writes,0);
 reset({paymentStatus:"PAID"});assert.equal((await post("otp","A",{action:"resend",stage:"pickup"})).status,403);assert.equal(writes,0);
 reset({paymentStatus:"PAID"});assert.equal((await post("otp","A",{action:"resend"})).status,400);assert.equal(writes,0);
});
test("self OTP exact readback returns only chosen stage and survives notification failure",async()=>{
 reset({paymentStatus:"PAID"});notifyFails=true;const r=await post("otp");assert.equal(r.status,200);assert.match(r.headers.get("cache-control")||"",/private.*no-store/);const p=await r.json();assert.equal(p.scope,"self");assert.equal(p.ownerId,"local-A");assert.equal(p.authSubject,"A");assert.equal(p.bookingId,"order");assert.equal(p.stage,"delivery");assert.equal(p.otpCode,row.otpCode);assert.match(p.otpCode,/^\d{6}$/);assert.equal(p.pickupCode,undefined);assert.equal(writes,1);assert.equal((await post("otp")).status,429);
});
test("self OTP CAS and readback reject changed fulfilment, cancellation or mismatched repository row",async()=>{
 reset({paymentStatus:"PAID"});changedBeforeWrite={fulfillment:"collection"};assert.equal((await post("otp")).status,429);assert.equal(writes,0);
 reset({paymentStatus:"PAID"});changedAfterWrite={status:"CANCELLED"};assert.equal((await post("otp")).status,409);assert.equal(notice,0);
 reset({paymentStatus:"PAID",id:"other"});assert.equal((await post("otp")).status,404);assert.equal(writes,0);
});
test("ambiguous or unsupported action scope fails before mutation",async()=>{
 for(const action of ["cancel","otp"] as const){reset({paymentStatus:"PAID"});for(const q of ["?scope=self&scope=admin","?scope=admin","?scope="])assert.equal((await post(action,"A",undefined,q)).status,400);assert.equal(writes,0)}
});
test("self parcel pickup is valid but merchant delivery pickup stays in its separate route scope",async()=>{
 reset({paymentStatus:"PAID",type:"DELIVERY",vendorId:null});
 const r=await post("otp","A",{action:"resend",stage:"pickup"});assert.equal(r.status,200);const p=await r.json();assert.equal(p.stage,"pickup");assert.equal(p.otpCode,undefined);assert.match(p.pickupCode,/^\d{6}$/);
 reset({paymentStatus:"PAID"});const old=await post("otp","B",{action:"resend",stage:"pickup"},"");assert.equal(old.status,200);const legacy=await old.json();assert.equal(legacy.scope,undefined);assert.match(legacy.pickupCode,/^\d{6}$/);
 reset({paymentStatus:"PAID",fulfillment:"collection"});assert.equal((await post("otp","B",{action:"resend",stage:"pickup"},"")).status,409);assert.equal(writes,0);
});

test("held owner action refuses cancellation and handover renewal without side effects",async()=>{
 for(const action of ["cancel","otp"] as const){reset({id:"order",aiAgentLog:{source:"noah-commerce"},paymentStatus:action==="otp"?"PAID":"PENDING"});held=true;assert.equal((await post(action)).status,409);assert.equal(writes,0);assert.equal(notice,0)}
});

test("direct OTP renewal on an unverified historical PAID row cannot create a code",async()=>{
 reset({paymentStatus:"PAID",paymentEvents:[]});
 const r=await post("otp");assert.equal(r.status,409);assert.equal(writes,0);assert.equal(notice,0);assert.equal((await r.json()).otpCode,undefined);
});
