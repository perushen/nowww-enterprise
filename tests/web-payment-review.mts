import assert from "node:assert/strict";
import test from "node:test";
import {reviewWebCheckout,sameReviewedCheckout,confirmedBookingId} from "../lib/web-checkout-review";
const origin="https://nowww.invalid",owner="db-owner",subject="auth-owner";
const booking={id:"noah_quote",userId:owner,total:100,totalCents:10000,creditAppliedCents:1000,currency:"zar",type:"GROCERY",status:"PENDING",paymentStatus:"UNPAID",paymentReview:"CLEAR",createdAt:"2026-12-24T09:00:00Z"};
const self={scope:"self",ownerId:owner,authSubject:subject,booking};
const opened:import("../lib/checkout-receipt").PrivateCheckoutReceipt={scope:"self",ownerId:owner,authSubject:subject,bookingId:booking.id,amountCents:9000,currency:"ZAR",provider:"paystack",mode:"paystack",reference:"ref-A",testMode:true,url:"https://checkout.paystack.com/local-fixture"};
const json=(path:string,body:unknown,status=200)=>({ok:status>=200&&status<300,status,url:origin+path,redirected:false,headers:new Headers({"content-type":"application/json"}),json:async()=>body}) as Response;
function harness(first:unknown=self,second:unknown=opened){const seen:Array<{path:string,init:RequestInit}>=[];let current=true;return {seen,retire:()=>{current=false},args:{origin,owner,bookingId:booking.id,expectedAmountCents:9000,isCurrent:()=>current,fetcher:async(path:string,init:RequestInit)=>{seen.push({path,init});return json(path,path.startsWith("/api/bookings")?first:second)}}}}
test("review verifies exact own persisted booking and exact charge receipt, not merely a provider URL",async()=>{
 const f=harness();assert.deepEqual(await reviewWebCheckout(f.args),opened);assert.deepEqual(f.seen.map(x=>x.path),["/api/bookings/noah_quote?scope=self","/api/checkout?scope=self"]);assert.deepEqual(JSON.parse(f.seen[1].init.body as string),{bookingId:"noah_quote",provider:"auto",expectedAmountCents:9000});
 for(const over of [{ownerId:"other"},{authSubject:"other"},{bookingId:"other"},{amountCents:1},{testMode:undefined},{mode:"stripe"},{reference:undefined},{url:"https://checkout.paystack.com.invalid/evil"}]){const g=harness(self,{...opened,...over});await assert.rejects(reviewWebCheckout(g.args));}
});
test("stale amount, wrong owner, completed order, or invalid credit prohibits provider checkout",async()=>{
 for(const row of [{...booking,totalCents:10001},{...booking,userId:"other"},{...booking,status:"COMPLETED"},{...booking,paymentStatus:"PAID"},{...booking,creditAppliedCents:undefined}]){const f=harness({...self,booking:row});await assert.rejects(reviewWebCheckout(f.args));assert.equal(f.seen.length,1)}
 const f=harness({...self,authSubject:undefined});await assert.rejects(reviewWebCheckout(f.args));assert.equal(f.seen.length,1);
});
test("retired account/request cannot return checkout link even if response is otherwise exact",async()=>{
 const f=harness();f.args.fetcher=async(path,init)=>{f.seen.push({path,init});if(path.includes("checkout"))f.retire();return json(path,path.includes("checkout")?opened:self)};
 await assert.rejects(reviewWebCheckout(f.args));
});
test("second tap requires exact same preview, and confirm response is deterministic and exact HTTP",()=>{
 assert.equal(sameReviewedCheckout(opened,opened),true);assert.equal(sameReviewedCheckout(opened,{...opened,reference:"ref-B"}),false);assert.equal(sameReviewedCheckout(opened,{...opened,testMode:false}),false);assert.equal(sameReviewedCheckout(opened,{...opened,url:"https://checkout.paystack.com/new"}),false);
 const p="/api/agent/confirm";const d={bookingId:"noah_quote",paymentStatus:"UNPAID"};
 assert.equal(confirmedBookingId(json(p,d),d,origin+p,"noah_quote"),"noah_quote");assert.throws(()=>confirmedBookingId(json(p,d,202),d,origin+p,"noah_quote"));assert.throws(()=>confirmedBookingId(json(p,{...d,bookingId:"other"}),{...d,bookingId:"other"},origin+p,"noah_quote"));
});

test("every web order entry hands off to verified internal review; only shared button can navigate provider",async()=>{
 const {readFileSync}=await import("node:fs");
 for(const name of ["app/order/page.tsx","components/agent/commerce-basket.tsx","components/ride/transport-request.tsx"]){
  const source=readFileSync(new URL("../"+name,import.meta.url),"utf8");assert.doesNotMatch(source,/["']\/api\/checkout["']/);assert.match(source,/confirmedBookingId\(/);assert.match(source,/window.location.assign\("\/track\/"\+encodeURIComponent\(/);
 }
 const button=readFileSync(new URL("../components/pay/checkout-button.tsx",import.meta.url),"utf8");
 assert.match(button,/reviewWebCheckout\(/);assert.match(button,/sameReviewedCheckout\(preview,fresh\)/);assert.match(button,/Open test payment/);
});

test("unresolved, malformed or missing payment review state blocks checkout before POST",async()=>{
 for(const state of ["HELD","REFUND_REVIEW","future",undefined]){
  const f=harness({...self,booking:{...self.booking,paymentReview:state}});
  await assert.rejects(reviewWebCheckout(f.args));assert.equal(f.seen.length,1);
 }
});
