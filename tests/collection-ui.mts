import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import * as policy from "../lib/customer-order-status";
const row = {id:"order",type:"GROCERY",userId:"buyer",vendorId:"store",fulfillment:"collection",status:"ARRIVED",paymentStatus:"PAID",merchantStatus:"READY",driverId:null,dispatchReady:false,aiAgentLog:{source:"noah-commerce",vendorId:"store",fulfillment:"collection"}};
test("collection readiness is exact and owner scoped",()=>{
 const eligible=(policy as any).collectionReadyForOwner;
 assert.equal(eligible(row,"buyer"),true);
 for(const invalid of [{userId:"other"},{vendorId:null},{vendorId:"other"},{fulfillment:"delivery"},{status:"PENDING"},{paymentStatus:"UNPAID"},{merchantStatus:"PREPARING"},{driverId:"driver"},{dispatchReady:true},{dispatchReady:undefined},{aiAgentLog:null}]) assert.equal(eligible({...row,...invalid},"buyer"),false,JSON.stringify(invalid));
 assert.equal(eligible(row,""),false);
});
test("client fails closed without explicit server permission and paid ready state",()=>{
 const allowed=(policy as any).canConfirmCollection;
 assert.equal(allowed({...row,paymentReview:"CLEAR",canConfirmCollection:true}),true);
 for(const invalid of [{paymentReview:"HELD"},{paymentReview:"REFUND_REVIEW"},{paymentReview:undefined},{canConfirmCollection:undefined},{canConfirmCollection:false},{status:"PENDING"},{merchantStatus:"PREPARING"},{paymentStatus:"REFUNDED"},{fulfillment:"delivery"}]) assert.equal(allowed({...row,paymentReview:"CLEAR",canConfirmCollection:true,...invalid}),false);
 assert.equal(allowed(null),false);
});
test("receipt is direct exact JSON, identifies this order and completed status",()=>{
 const check=(policy as any).matchesCollectionReceipt;
 const expected="https://nowww.invalid/api/agent/collected";
 const meta={status:200,redirected:false,url:expected,headers:new Headers({"content-type":"application/json; charset=utf-8"})};
 const data={ok:true,bookingId:"order",status:"COMPLETED"};
 assert.equal(check(meta,data,"order",expected),true);
 for(const mismatch of [{status:201},{status:202},{redirected:true},{url:expected+"/"},{headers:new Headers({"content-type":"text/html"})}]) assert.equal(check({...meta,...mismatch},data,"order",expected),false);
 for(const mismatch of [{ok:false},{bookingId:"other"},{status:"ARRIVED"},{bookingId:undefined}]) assert.equal(check(meta,{...data,...mismatch},"order",expected),false);
});
test("all four collection entry points use shared eligibility; server declares permission",()=>{
 for(const file of ["app/orders/page.tsx","app/track/[id]/page.tsx","mobile/app/orders.tsx","mobile/app/track.tsx"]){const source=readFileSync(file,"utf8");assert.match(source,/canConfirmCollection\(/,file)}
 for(const file of ["app/api/bookings/route.ts","app/api/bookings/[id]/route.ts"]){assert.match(readFileSync(file,"utf8"),/collectionReadyForOwner\(/,file)}
});
