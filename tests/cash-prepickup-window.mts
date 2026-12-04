import assert from "node:assert/strict";
import {test} from "node:test";
import {cashPrepickupIssue,cashWindow} from "../lib/cash-live/prepickup-window";
const now=Date.parse("2026-12-04T12:00:00Z"),past=(n:number)=>new Date(now-n).toISOString();
const input={status:"PENDING",paymentStatus:"UNPAID",merchantStatus:"AWAITING_PAYMENT",custody:"NOT_COLLECTED",
  selectedAt:past(600_001),merchantAcceptedAt:past(1_800_001),merchantReadyAt:past(900_001),now};
test("deadline remains open at the last permitted millisecond and fails closed on bad timestamps",()=>{
 assert.equal(cashWindow(past(600_000),"selectedAt",now),"OPEN");
 assert.equal(cashWindow(past(600_001),"selectedAt",now),"EXPIRED");
 assert.equal(cashWindow("bad","selectedAt",now),"UNVERIFIED");
 assert.equal(cashWindow(past(-1),"selectedAt",now),"UNVERIFIED");
});
test("pending cash orders distinguish store acceptance, packing and dispatch expiry",()=>{
 assert.equal(cashPrepickupIssue(input),"STORE_ACCEPTANCE_EXPIRED");
 assert.equal(cashPrepickupIssue({...input,merchantStatus:"PREPARING"}),"PREPARATION_EXPIRED");
 assert.equal(cashPrepickupIssue({...input,merchantStatus:"READY"}),"DISPATCH_EXPIRED");
 assert.equal(cashPrepickupIssue({...input,selectedAt:null}),"TIMESTAMP_UNVERIFIED");
});
test("existing offers, assigned orders and collected money are not styled as pre-pickup exceptions",()=>{
 assert.equal(cashPrepickupIssue({...input,merchantStatus:"READY",activeOfferUntil:past(-1000)}),undefined);
 assert.equal(cashPrepickupIssue({...input,merchantStatus:"READY",activeOfferUntil:past(0)}),"DISPATCH_EXPIRED");
 for (const x of [{status:"ASSIGNED"},{status:"CANCELLED"},{status:"COMPLETED"},{paymentStatus:"PAID"},{custody:"WITH_GENERAL"}])
   assert.equal(cashPrepickupIssue({...input,...x}),undefined);
});
