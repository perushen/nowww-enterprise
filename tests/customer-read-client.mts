import assert from "node:assert/strict";
import test from "node:test";
import * as contract from "../lib/customer-order-status";
import {readFileSync} from "node:fs";
const url="https://nowww.invalid/api/bookings?take=40";
const meta={status:200,redirected:false,url,headers:new Headers({"content-type":"application/json; charset=utf-8"})};
const row={id:"b1",userId:"customer",type:"GROCERY",status:"ARRIVED",paymentStatus:"PAID",total:100,createdAt:"2026-12-24T00:00:00Z",fulfillment:"collection",merchantStatus:"READY",canConfirmCollection:true};
test("direct HTTP JSON verification for private feeds",()=>{
 const exact=(contract as any).isDirectOrderJson;
 assert.equal(exact(meta,url),true);
 for(const change of [{status:202},{redirected:true},{url:url+"&scope=admin"},{headers:new Headers({"content-type":"text/html"})},{url:""}])assert.equal(exact({...meta,...change},url),false);
});
test("reject partial, foreign, duplicate, or invented private order list",()=>{
 const match=(contract as any).matchesCustomerOrders;
 const payload={scope:"self",ownerId:"customer",bookings:[row]};
 assert.equal(match(payload,"customer"),true);
 assert.equal(match({scope:"anonymous",bookings:[]},"customer"),true);
 assert.equal(match({...payload,bookings:[]},"customer"),true);
 for(const invalid of [{scope:"admin"},{ownerId:"other"},{ownerId:undefined},{bookings:undefined},{bookings:[{...row,userId:"other"}]},{bookings:[row,row]},{bookings:[null]},{bookings:[{...row,total:"100"}]},{bookings:[{...row,paymentStatus:"UNKNOWN"}]},{bookings:[{...row,createdAt:"bad"}]},{bookings:[{...row,id:""}]},{scope:"anonymous"}])assert.equal(match({...payload,...invalid},"customer"),false,JSON.stringify(invalid));
});
test("exact detail must be own requested id and owner",()=>{
 const match=(contract as any).matchesCustomerBooking;
 const payload={scope:"self",ownerId:"customer",booking:row};
 assert.equal(match(payload,"b1","customer"),true);
 for(const invalid of [{scope:"admin"},{ownerId:"other"},{booking:{...row,id:"b2"}},{booking:{...row,userId:"other"}},{booking:null},{ownerId:undefined}])assert.equal(match({...payload,...invalid},"b1","customer"),false);
});
test("web and native customers send explicit self detail and validate private reads",()=>{
 for(const f of ["app/orders/page.tsx","components/home/active-order.tsx","components/agent/agent-order.tsx","mobile/src/api.ts"]){const s=readFileSync(f,"utf8");assert.match(s,/matchesCustomerOrders\(/,f);assert.match(s,/isDirectOrderJson\(/,f)}
 for(const f of ["app/track/[id]/page.tsx","mobile/src/api.ts"]){const s=readFileSync(f,"utf8");assert.match(s,/matchesCustomerBooking\(/,f);assert.match(s,/\?scope=self/,f)}
});

test("native account switches retire all private customer screens",()=>{
 const hook=readFileSync("mobile/src/use-private-order-account.ts","utf8");
 assert.match(hook,/onAuthStateChange/);
 assert.match(hook,/revision===requested/);
 assert.match(hook,/generation:\(previous\?\.generation\?\?0\)\+1/);
 for(const file of ["mobile/app/orders.tsx","mobile/app/track.tsx","mobile/app/checkout.tsx"]){
  const source=readFileSync(file,"utf8");
  assert.match(source,/usePrivateOrderAccount\(\)/,file);
  assert.match(source,/key=\{account\.generation/,file);
 }
});
test("web self cancellation and handover receipts require exact local owner, stage and private response",()=>{
 const cancel=contract.matchesCancellationReceipt, handover=contract.matchesHandoverReceipt;
 const c={scope:"self",ownerId:"customer",booking:{id:"b1",userId:"customer",status:"CANCELLED",paymentStatus:"PAID",otpCode:null,pickupCode:null,canConfirmCollection:false}};
 assert.equal(cancel(meta,c,"b1",url,"customer"),true);
 for(const bad of [{scope:"admin"},{ownerId:"other"},{booking:{...c.booking,userId:"other"}},{booking:{...c.booking,id:"other"}},{booking:{...c.booking,status:"PENDING"}},{booking:{...c.booking,otpCode:"111111"}},{booking:{...c.booking,stripePaymentIntentId:"private"}}])assert.equal(cancel(meta,{...c,...bad},"b1",url,"customer"),false);
 const d={scope:"self",ownerId:"customer",ok:true,bookingId:"b1",stage:"delivery",otpCode:"001234"};
 assert.equal(handover(meta,d,"b1","delivery",url,"customer"),true);
 for(const bad of [{scope:"admin"},{ownerId:"other"},{bookingId:"other"},{stage:"pickup"},{otpCode:"1234"},{pickupCode:"222222"},{ok:false}])assert.equal(handover(meta,{...d,...bad},"b1","delivery",url,"customer"),false);
 assert.equal(handover({...meta,status:202},d,"b1","delivery",url,"customer"),false);
 assert.equal(cancel({...meta,redirected:true},c,"b1",url,"customer"),false);
 const pickup={...d,stage:"pickup",otpCode:undefined,pickupCode:"001234"};
 assert.equal(handover(meta,pickup,"b1","pickup",url,"customer"),true);
});
