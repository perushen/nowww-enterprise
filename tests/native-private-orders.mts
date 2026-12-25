import assert from "node:assert/strict";
import test from "node:test";
import {build} from "esbuild";
import {fileURLToPath} from "node:url";

// The real native API and request module run against synthetic session and HTTP
// boundaries; no device, auth provider, payment, actual orders or network calls.
const base="https://nowww.invalid";
const bundle=await build({entryPoints:[fileURLToPath(new URL("../mobile/src/api.ts",import.meta.url))],bundle:true,platform:"node",format:"iife",globalName:"nativeApi",write:false,plugins:[{name:"local-only",setup(b){
 b.onResolve({filter:/^\.\/(session|api-base)$/},a=>({path:a.path,namespace:"fixture"}));
 b.onLoad({filter:/.*/,namespace:"fixture"},a=>({loader:"js",contents:a.path==="./api-base"?"export const API_BASE=fixture.base;":"export const currentSession=()=>fixture.read();export const accessToken=async()=> (await fixture.read())?.access_token??null;export const supabase=fixture.supabase;"}));
}}]});
const session=(id:string,token=id+"-token",expires_at=Math.floor(Date.now()/1000)+3600)=>({user:{id},access_token:token,expires_at});
const order={id:"order",userId:"local-A",type:"GROCERY",status:"ARRIVED",paymentStatus:"PAID",total:100,createdAt:"2026-12-24T00:00:00Z"};
const list=(authSubject="A")=>({scope:"self",ownerId:"local-A",authSubject,bookings:[order]});
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r});return {promise,resolve}}
function harness() {
 let current:ReturnType<typeof session>|null=session("A");
 let read=()=>Promise.resolve(current);
 let refresh=()=>Promise.resolve({data:{session:current},error:null});
 const callbacks=new Set<(event:string,s:typeof current)=>void>();
 const seen:Array<{url:string,init:RequestInit}>=[];
 let respond=(url:string,_init:RequestInit)=>Promise.resolve(http(url,list()));
 const fixture={base,read:()=>read(),supabase:{auth:{refreshSession:()=>refresh(),onAuthStateChange:(cb:(event:string,s:typeof current)=>void)=>{callbacks.add(cb);return {data:{subscription:{unsubscribe:()=>callbacks.delete(cb)}}}}}}};
 const api=new Function("fixture","fetch",bundle.outputFiles[0].text+"\nreturn nativeApi;")(fixture,async(url:string,init:RequestInit)=>{seen.push({url,init});return respond(url,init)});
 return {api,seen,callbacks,change(s:typeof current,event="SIGNED_IN"){current=s;for(const cb of callbacks)cb(event,s)},read(fn:typeof read){read=fn},refresh(fn:typeof refresh){refresh=fn},respond(fn:typeof respond){respond=fn}};
}
function http(url:string,payload:unknown,status=200){return {status,ok:status>=200&&status<300,url,redirected:false,headers:new Headers({"Content-Type":"application/json"}),json:async()=>payload} as Response}
const scopeError=(e:unknown)=> (e as {code?:string}).code==="ACCOUNT_CHANGED";
const unverified=(e:unknown)=> (e as {code?:string}).code==="UNVERIFIED_RESPONSE";
test("native exact self list binds to displayed auth subject, omits ambient cookies and unsubscribes",async()=>{
 const f=harness();assert.deepEqual(await f.api.listBookings("A"),[order]);assert.equal(f.seen.length,1);assert.equal(f.seen[0].init.credentials,"omit");assert.equal(new Headers(f.seen[0].init.headers).get("x-nowww-auth-mode"),"bearer");assert.equal(new Headers(f.seen[0].init.headers).get("authorization"),"Bearer A-token");assert.equal(f.callbacks.size,0);
});
test("valid internally consistent foreign list or detail must be refused",async()=>{
 const f=harness();f.respond(async url=>http(url,list("B")));await assert.rejects(f.api.listBookings("A"),unverified);
 f.respond(async url=>http(url,{scope:"self",ownerId:"local-A",authSubject:"B",booking:order}));await assert.rejects(f.api.getBooking("order","A"),unverified);
 assert.equal(f.callbacks.size,0);
});
test("sign-out or different account before sending prevents HTTP",async()=>{
 for(const next of [null,session("B")]){const f=harness();f.change(next);await assert.rejects(f.api.listBookings("A"),scopeError);assert.equal(f.seen.length,0);assert.equal(f.callbacks.size,0)}
});
test("stale initial read cannot authorize after A to B to A",async()=>{
 const f=harness();const d=deferred<ReturnType<typeof session>|null>();f.read(()=>d.promise);const pending=f.api.getBooking("order","A");
 f.change(session("B"));f.change(session("A"));d.resolve(session("A"));await assert.rejects(pending,scopeError);assert.equal(f.seen.length,0);assert.equal(f.callbacks.size,0);
});
test("late private read and action receipts are discarded, including A to B to A",async()=>{
 for(const action of ["detail","collect"]){const f=harness();const d=deferred<Response>();const hit=deferred<void>();f.respond(async()=>{hit.resolve();return d.promise});
 const pending=action==="detail"?f.api.getBooking("order","A"):f.api.confirmCollected("order","A");await hit.promise;f.change(session("B"));f.change(session("A"));
 d.resolve(http(f.seen[0].url,action==="detail"?{scope:"self",ownerId:"local-A",authSubject:"A",booking:order}:{ok:true,bookingId:"order",status:"COMPLETED",authSubject:"A"}));
 await assert.rejects(pending,scopeError);assert.equal(f.callbacks.size,0)}
});
test("same-account token rotation works, but refresh for different account cannot be used",async()=>{
 const f=harness();f.change(session("A","expired",1));f.refresh(async()=>{const fresh=session("A","rotated");f.change(fresh,"TOKEN_REFRESHED");return {data:{session:fresh},error:null}});assert.deepEqual(await f.api.listBookings("A"),[order]);assert.equal(new Headers(f.seen[0].init.headers).get("authorization"),"Bearer rotated");
 const g=harness();g.change(session("A","expired",1));g.refresh(async()=>({data:{session:session("B")},error:null}));await assert.rejects(g.api.listBookings("A"),scopeError);assert.equal(g.seen.length,0);
});
test("wrong owner action receipt and anonymous response never represent success",async()=>{
 const f=harness();f.respond(async url=>http(url,{ok:true,bookingId:"order",status:"COMPLETED",authSubject:"B"}));await assert.rejects(f.api.confirmCollected("order","A"),unverified);
 f.respond(async url=>http(url,{scope:"anonymous",bookings:[]}));await assert.rejects(f.api.listBookings("A"),unverified);
});
test("private body read remains bound after headers and same-account refresh is not an account switch",async()=>{
 const f=harness();const body=deferred<unknown>();const hit=deferred<void>();
 f.respond(async url=>({...http(url,list()),json:()=>{hit.resolve();return body.promise}} as Response));
 const pending=f.api.listBookings("A");await hit.promise;f.change(session("A","new"),"TOKEN_REFRESHED");body.resolve(list());assert.deepEqual(await pending,[order]);
 const g=harness();const body2=deferred<unknown>();const hit2=deferred<void>();
 g.respond(async url=>({...http(url,list()),json:()=>{hit2.resolve();return body2.promise}} as Response));
 const pending2=g.api.listBookings("A");await hit2.promise;g.change(null,"SIGNED_OUT");body2.resolve(list());await assert.rejects(pending2,scopeError);assert.equal(g.callbacks.size,0);
});
test("checkout, verification, cancel and delivery-code responses cannot cross account switch",async()=>{
 for(const call of [(a:any)=>a.checkout("order","A",9000),(a:any)=>a.verifyPayment(openedReceipt(),"A"),(a:any)=>a.cancelBooking("order","A"),(a:any)=>a.renewCode("order","delivery",undefined,{subject:"A"})]){
  const f=harness();const d=deferred<Response>();const hit=deferred<void>();f.respond(async()=>{hit.resolve();return d.promise});
  const p=call(f.api);await hit.promise;f.change(session("B"));d.resolve(http(f.seen[0].url,{ok:true}));await assert.rejects(p,scopeError);assert.equal(f.callbacks.size,0);assert.equal(f.seen[0].init.credentials,"omit")
 }
});
test("private requests reject accepted/redirected/html/empty success without advancing screens",async()=>{
 for(const bad of [(url:string)=>http(url,{},202),(url:string)=>({...http(url,{}),redirected:true}),(url:string)=>({...http(url,{}),headers:new Headers({"content-type":"text/html"})}),(url:string)=>http(url,null)]){
  const f=harness();f.respond(async url=>bad(url) as Response);await assert.rejects(f.api.checkout("order","A",9000),unverified);assert.equal(f.callbacks.size,0);
 }
});
test("native cancellation requires the exact cancelled order, never infers success from an empty acknowledgement",async()=>{
 const f=harness();
 for(const p of [{ok:true},{booking:null},{booking:{id:"other",status:"CANCELLED"}},{booking:{id:"order",status:"PENDING"}}]){f.respond(async url=>http(url,p));await assert.rejects(f.api.cancelBooking("order","A"),unverified)}
 f.respond(async url=>http(url,cancelReceipt()));assert.equal((await f.api.cancelBooking("order","A")).booking.status,"CANCELLED");
});

function cancelReceipt(over:Record<string,unknown>={}){return {scope:"self",ownerId:"local-A",authSubject:"A",booking:{id:"order",userId:"local-A",status:"CANCELLED",paymentStatus:"UNPAID",otpCode:null,pickupCode:null,canConfirmCollection:false},...over}}
test("native self cancellation requires verified subject, scope, owner and retired codes",async()=>{
 const f=harness();
 for(const p of [cancelReceipt({authSubject:"B"}),cancelReceipt({scope:"admin"}),cancelReceipt({ownerId:"local-B"}),cancelReceipt({booking:{...cancelReceipt().booking,otpCode:"111111"}}),cancelReceipt({booking:{...cancelReceipt().booking,paymentStatus:"unknown"}})]){
  f.respond(async url=>http(url,p));await assert.rejects(f.api.cancelBooking("order","A"),unverified)
 }
 f.respond(async url=>http(url,cancelReceipt()));await f.api.cancelBooking("order","A");assert.match(f.seen.at(-1)!.url,/cancel\?scope=self$/);
});
test("native self handover code requires exact subject, stage, booking and six digits; merchant path separate",async()=>{
 const f=harness();const p={scope:"self",ownerId:"local-A",authSubject:"A",bookingId:"order",stage:"delivery",ok:true,otpCode:"001234"};
 for(const change of [{authSubject:"B"},{bookingId:"other"},{stage:"pickup"},{otpCode:"123"},{pickupCode:"222222"},{ok:false},{scope:"admin"},{ownerId:undefined}]){
  f.respond(async url=>http(url,{...p,...change}));await assert.rejects(f.api.renewCode("order","delivery",undefined,{subject:"A"}),unverified);
 }
 f.respond(async url=>http(url,p));assert.equal((await f.api.renewCode("order","delivery",undefined,{subject:"A"})).otpCode,"001234");assert.match(f.seen.at(-1)!.url,/otp\?scope=self$/);
 f.respond(async url=>http(url,{ok:true,pickupCode:"123456"}));assert.equal((await f.api.renewCode("order","pickup")).pickupCode,"123456");assert.match(f.seen.at(-1)!.url,/otp$/);
});

function openedReceipt(over:Record<string,unknown>={}){return {scope:"self",ownerId:"local-A",authSubject:"A",bookingId:"order",amountCents:9000,currency:"ZAR",provider:"paystack",mode:"paystack",testMode:true,reference:"ref-A",url:"https://checkout.paystack.com/synthetic",...over}}
test("native checkout sends only booking and reviewed amount, refuses malformed/cross-order hosted attempt",async()=>{
 const f=harness();
 for(const over of [{authSubject:"B"},{bookingId:"other"},{amountCents:9001},{currency:"USD"},{testMode:undefined},{provider:"stripe"},{reference:undefined},{url:"https://checkout.paystack.com.invalid/synthetic"},{scope:"admin"},{mode:"demo"}]){
  f.respond(async url=>http(url,openedReceipt(over)));await assert.rejects(f.api.checkout("order","A",9000),unverified);
 }
 f.respond(async url=>http(url,openedReceipt()));const p=await f.api.checkout("order","A",9000);assert.equal(p.reference,"ref-A");assert.match(f.seen.at(-1)!.url,/checkout\?scope=self$/);assert.deepEqual(JSON.parse(f.seen.at(-1)!.init.body as string),{bookingId:"order",expectedAmountCents:9000});
});
test("payment result must bind the exact attempt, owner, amount, mode and known state",async()=>{
 const f=harness(),opened=openedReceipt();const p={ok:true,scope:"self",ownerId:"local-A",authSubject:"A",bookingId:"order",provider:"paystack",reference:"ref-A",amountCents:9000,currency:"ZAR",testMode:true,bookingStatus:"PENDING",paymentStatus:"pending"};
 for(const over of [{authSubject:"B"},{ownerId:"local-B"},{bookingId:"other"},{reference:"ref-B"},{amountCents:10000},{testMode:false},{paymentStatus:"maybe"},{paymentStatus:["paid"]},{ok:false},{bookingStatus:"unknown"},{provider:"stripe"}]){
  f.respond(async url=>http(url,{...p,...over}));await assert.rejects(f.api.verifyPayment(opened,"A"),unverified);
 }
 f.respond(async url=>http(url,p));assert.equal(await f.api.verifyPayment(opened,"A"),"pending");assert.match(f.seen.at(-1)!.url,/reference=ref-A&bookingId=order&scope=self$/);
 f.respond(async url=>http(url,{...p,paymentStatus:"paid",bookingStatus:"CANCELLED"}));assert.equal(await f.api.verifyPayment(opened,"A"),"cancelled");
});

test("ride and basket confirmation require exact direct receipt for displayed quote and account",async()=>{
 for(const [fn,prefix,path] of [["confirmRide","trip_","/api/transport/confirm"],["confirmBasket","noah_","/api/agent/confirm"]]){
  const f=harness();const data={bookingId:prefix+"q1",paymentStatus:"UNPAID"};
  f.respond(async url=>http(url,data));assert.deepEqual(await f.api[fn]("token","q1","A"),data);
  assert.equal(f.seen[0].url,base+path);assert.equal(f.seen[0].init.credentials,"omit");
  for(const bad of [{...data,bookingId:"foreign"},{...data,paymentStatus:"UNKNOWN"},{bookingId:data.bookingId}]){
   f.respond(async url=>http(url,bad));await assert.rejects(f.api[fn]("token","q1","A"),unverified);
  }
  f.respond(async url=>http(url,data,202));await assert.rejects(f.api[fn]("token","q1","A"),unverified);
  f.respond(async url=>({...http(url,data),redirected:true}));await assert.rejects(f.api[fn]("token","q1","A"),unverified);
  f.change(session("B"));const n=f.seen.length;await assert.rejects(f.api[fn]("token","q1","A"),scopeError);assert.equal(f.seen.length,n);
 }
});
test("native confirm rejection releases only exact initial authenticated direct result",async()=>{
 for(const [status,code,redirected,expected] of [[409,"confirmation_rejected",false,true],[409,"confirmation_unknown",false,false],[409,"confirmation_rejected",true,false],[503,"confirmation_unknown",false,false],[401,undefined,false,true],[403,undefined,false,false]] as const){
  const f=harness();f.respond(async url=>({...http(url,{error:"fixture",code},status),redirected}));
  await assert.rejects(f.api.confirmRide("token","q1","A"),e=>f.api.nativeInitialRejection(e)===expected);
 }
});
test("native confirmation recovery verifies persisted own exact subject and transport type; 404 remains unknown",async()=>{
 const f=harness(),trip={...order,id:"trip_q1",type:"RIDE"};
 const own={scope:"self",ownerId:"local-A",authSubject:"A",booking:trip};
 f.respond(async url=>http(url,own));assert.deepEqual(await f.api.readNativeConfirmation("q1","A","transport"),trip);
 assert.equal(f.seen[0].url,base+"/api/bookings/trip_q1?scope=self");
 for(const response of [{...own,authSubject:"B"},{...own,booking:{...trip,id:"trip_q2"}},{...own,booking:{...trip,type:"GROCERY"}}]){
  f.respond(async url=>http(url,response));await assert.rejects(f.api.readNativeConfirmation("q1","A","transport"),unverified);
 }
 f.respond(async url=>http(url,{error:"not found"},404));await assert.rejects(f.api.readNativeConfirmation("q1","A","transport"));
 const noah={...order,id:"noah_q1"};f.respond(async url=>http(url,{...own,booking:noah}));assert.deepEqual(await f.api.readNativeConfirmation("q1","A","commerce"),noah);
});

test("native quotes bind account and require actual quote ID, expiry and reviewed tier",async()=>{
 const f=harness(),input={pickup:{address:"Fixture",lat:-30,lng:30},dropoff:{address:"Fixture two",lat:-30.1,lng:30.1},productId:"go"};
 const quote={id:"q1",testMode:true,totalCents:12345,productId:"go",availableDrivers:1,expiresAt:Date.now()+60000,route:{distanceKm:12,durationMin:20}};
 f.respond(async url=>http(url,{token:"signed",quote}));assert.equal((await f.api.quoteRide(input,"A")).id,"q1");
 assert.equal(f.seen[0].init.credentials,"omit");
 for(const q of [{...quote,id:undefined},{...quote,testMode:undefined},{...quote,expiresAt:0},{...quote,productId:"xl"},{...quote,availableDrivers:-1},{...quote,route:null}]){
  f.respond(async url=>http(url,{token:"signed",quote:q}));await assert.rejects(f.api.quoteRide(input,"A"),unverified);
 }
 const basket={id:"q2",testMode:true,fulfillment:"collection",totalCents:4000,expiresAt:Date.now()+60000,merchant:"Fixture",items:[{productId:"p",name:"Fixture bread",quantity:2,unitCents:2000}]};
 const requested={items:[{productId:"p",quantity:2}],fulfillment:"collection"};
 f.respond(async url=>http(url,{token:"signed",quote:basket}));assert.equal((await f.api.quoteBasket(requested,"A")).id,"q2");
 for(const bad of [{...basket,totalCents:4001},{...basket,fulfillment:"delivery"},{...basket,items:[{...basket.items[0],productId:"other"}]},{...basket,items:[{...basket.items[0],quantity:1}]}]){
  f.respond(async url=>http(url,{token:"signed",quote:bad}));await assert.rejects(f.api.quoteBasket(requested,"A"),unverified);
 }
});
