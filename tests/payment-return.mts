import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {checkPayment,paymentCheckUrl,returnParams} from "../lib/payment-return";
const origin="https://nowww.invalid",owner="local-A",context={origin,owner};
const paystack=returnParams(new URLSearchParams("provider=paystack&trxref=T1&reference=T1&booking_id=b1"));
const stripe=returnParams(new URLSearchParams("provider=stripe&session_id=cs_1&booking_id=b1"));
const demo=returnParams(new URLSearchParams("provider=demo&demo=1&booking_id=b1"));
const base={scope:"self",ownerId:owner,authSubject:"A",bookingId:"b1",ok:true,provider:"paystack",reference:"T1",amountCents:9000,currency:"ZAR",bookingStatus:"PENDING",paymentStatus:"paid",testMode:true};
const row={id:"b1",userId:owner,type:"GROCERY",status:"PENDING",paymentStatus:"TEST_PAID",paymentReview:"CLEAR",paymentProvider:"paystack",total:100,totalCents:10000,creditAppliedCents:1000,currency:"zar",createdAt:"2026-12-24T00:00:00Z"};
const detail={scope:"self",ownerId:owner,authSubject:"A",booking:row};
function response(path:string,body:unknown,over:Record<string,unknown>={}){return {ok:true,status:200,url:origin+path,redirected:false,headers:new Headers({"Content-Type":"application/json"}),json:async()=>body,...over} as Response}
function pair(receipt:unknown=base,owned:unknown=detail,over:Record<string,unknown>={}){return async(path:string)=>response(path,path.startsWith("/api/bookings")?owned:receipt,over)}
test("lost connection and interrupted body are offline, not payment failure",async()=>{
 assert.deepEqual(await checkPayment(paystack,async()=>{throw Error("Network failed")},context),{status:"offline"});
 assert.deepEqual(await checkPayment(paystack,async p=>response(p,{}, {json:async()=>{throw TypeError("cut off")}}),context),{status:"offline"});
});
test("HTTP refused, partial, redirected, wrong URL or HTML is not a provider verdict",async()=>{
 for(const extra of [{status:404,ok:false},{status:502,ok:false},{status:202},{redirected:true},{url:origin+"/login"},{headers:new Headers({"content-type":"text/html"})}])assert.deepEqual(await checkPayment(paystack,pair(base,detail,extra),context),{status:"unverified"});
});
test("paid and pending require exact scope, provider reference, subject and separately read persisted booking",async()=>{
 assert.deepEqual(await checkPayment(paystack,pair(),context),{status:"paid",id:"b1",testMode:true});
 const receipt={...base,paymentStatus:"pending",testMode:false};
 const pending={...detail,booking:{...row,paymentStatus:"PENDING"}};
 assert.deepEqual(await checkPayment(paystack,pair(receipt,pending),context),{status:"pending",id:"b1",testMode:false});
 for(const bad of [{ownerId:"other"},{bookingId:"other"},{reference:"T2"},{provider:"stripe"},{authSubject:"B"},{testMode:undefined},{amountCents:1},{ok:false},{scope:"admin"},{paymentStatus:"future"}])assert.deepEqual(await checkPayment(paystack,pair({...base,...bad}),context),{status:"unverified"});
 for(const bad of [{userId:"other"},{paymentStatus:"UNPAID"},{paymentStatus:"PAID"},{paymentProvider:"stripe"},{totalCents:20000}])assert.deepEqual(await checkPayment(paystack,pair(base,{...detail,booking:{...row,...bad}}),context),{status:"unverified"});
});
test("strict return rejects mixed, duplicate or legacy unbound references before fetching",async()=>{
 assert.equal(paymentCheckUrl(paystack),"/api/checkout/paystack/confirm?reference=T1&bookingId=b1&scope=self");
 assert.equal(paymentCheckUrl(stripe),"/api/checkout/confirm?session_id=cs_1&bookingId=b1&scope=self");
 assert.equal(paymentCheckUrl(demo),"/api/bookings/b1?scope=self");
 for(const query of ["provider=paystack&reference=T1","provider=paystack&reference=T1&trxref=T2&booking_id=b1","provider=stripe&session_id=cs_1&booking_id=b1&booking_id=b2","provider=stripe&session_id=cs_1&reference=T1&booking_id=b1","reference=T1&booking_id=b1","provider=demo&booking_id=b1","booking_id=b1"]){
  const p=returnParams(new URLSearchParams(query));assert.equal(paymentCheckUrl(p),null);assert.deepEqual(await checkPayment(p,async()=>{throw Error("must not fetch")},context),{status:"unverified"});
 }
});
test("a deliberate cancellation propagates abort; signed-out and retired accounts cannot read or display",async()=>{
 await assert.rejects(checkPayment(paystack,async()=>{throw new DOMException("aborted","AbortError")},context),(e:Error)=>e.name==="AbortError");
 assert.deepEqual(await checkPayment(paystack,async()=>{throw Error("must not fetch")},{...context,owner:""}),{status:"unverified"});
 let current=true;assert.deepEqual(await checkPayment(paystack,async p=>{current=false;return response(p,base)},{...context,isCurrent:()=>current}),{status:"unverified"});
});
test("failed requires genuinely unpaid order, Stripe unpaid is pending, malformed verdict is unknown",async()=>{
 const pending={...detail,booking:{...row,paymentStatus:"PENDING"}};
 assert.deepEqual(await checkPayment(paystack,pair({...base,paymentStatus:"failed",testMode:false},pending),context),{status:"failed",id:"b1",testMode:false});
 assert.equal((await checkPayment(paystack,pair({...base,paymentStatus:"failed"},detail),context)).status,"unverified");
 const s={...base,provider:"stripe",sessionId:"cs_1",reference:undefined,paymentStatus:"unpaid"};
 assert.equal((await checkPayment(stripe,pair(s,{...pending,booking:{...pending.booking,paymentProvider:"stripe"}}),context)).status,"pending");
 assert.equal((await checkPayment(paystack,pair({...base,paymentStatus:["paid"]}),context)).status,"unverified");
});
test("cancelled late payment shows refund status no retry, never fulfilment confirmation",async()=>{
 const paidCancelled={...detail,booking:{...row,status:"CANCELLED",paymentStatus:"REFUNDED",creditAppliedCents:0}};
 assert.deepEqual(await checkPayment(paystack,pair({...base,bookingStatus:"CANCELLED",testMode:false},paidCancelled),context),{status:"cancelled",id:"b1",paymentObserved:true,testMode:false});
 const uncharged={...detail,booking:{...row,status:"CANCELLED",paymentStatus:"UNPAID"}};
 assert.deepEqual(await checkPayment(paystack,pair({...base,bookingStatus:"CANCELLED",paymentStatus:"failed"},uncharged),context),{status:"cancelled",id:"b1",paymentObserved:false,testMode:true});
});
test("demo return requires actual own stored demo settlement, never a URL flag alone",async()=>{
 const d={...detail,booking:{...row,paymentProvider:"demo",paymentStatus:"PAID",aiAgentLog:{payment:{mode:"demo"}}}};
 assert.deepEqual(await checkPayment(demo,pair(base,d),context),{status:"paid",id:"b1",testMode:true});
 assert.equal((await checkPayment(demo,pair(base,detail),context)).status,"unverified");
});
test("browser confirmation checks through module, owner generation, online retry and safe failure path",()=>{
 const page=readFileSync(new URL("../app/checkout/success/page.tsx",import.meta.url),"utf8");
 assert.match(page,/checkPayment\(params, \(url\) => apiFetch\(/);assert.match(page,/owner,origin:window.location.origin,isCurrent:current/);
 assert.match(page,/addEventListener\("online"/);assert.match(page,/subscribe\(/);assert.match(page,/Do not pay again/);
 assert.match(page,/status === "failed" && id \?[\s\S]*?Try paying again/);
});

test("held payment and refund review supersede stale paid verdict or a 502, never invite payment again",async()=>{
 for(const state of ["HELD","REFUND_REVIEW"]){
  const held={...detail,booking:{...row,paymentReview:state,paymentStatus:"PENDING"}};
  assert.deepEqual(await checkPayment(paystack,pair({...base,paymentStatus:"pending"},held),context),{status:"review",id:"b1"});
  assert.deepEqual(await checkPayment(paystack,async p=>p.startsWith("/api/bookings")?response(p,held):response(p,{error:"Review required"},{status:502,ok:false}),context),{status:"review",id:"b1"});
 }
});

test("an already held order never contacts payment confirmation and retired account cannot see a hold",async()=>{
 const held={...detail,booking:{...row,paymentReview:"HELD"}};const reads:string[]=[];
 assert.deepEqual(await checkPayment(stripe,async p=>{reads.push(p);return response(p,held)},context),{status:"review",id:"b1"});assert.deepEqual(reads,["/api/bookings/b1?scope=self"]);
 let current=true;assert.deepEqual(await checkPayment(stripe,async p=>{current=false;return response(p,held)},{...context,isCurrent:()=>current}),{status:"unverified"});
});

test("test receipts remain distinct from live settlement and full sandbox refund",async()=>{
 assert.equal((await checkPayment(paystack,pair({...base,testMode:false}),context)).status,"unverified");
 assert.deepEqual(await checkPayment(paystack,pair(base,{...detail,booking:{...row,paymentStatus:"TEST_REFUNDED"}}),context),{status:"test_refunded",id:"b1",testMode:true});
 assert.deepEqual(await checkPayment(paystack,pair({...base,bookingStatus:"CANCELLED"},{...detail,booking:{...row,status:"CANCELLED"}}),context),{status:"cancelled",id:"b1",testMode:true,paymentObserved:true});
});
