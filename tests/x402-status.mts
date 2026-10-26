import assert from "node:assert/strict";
import test from "node:test";
import { x402ReadStatus } from "../lib/x402-status";
const id = "bk_123";
const confirmed = {bookingId:id,provider:"x402-mainnet",bookingStatus:"PAID",available:false,
  attempt:{status:"PAID",transaction:"0x"+"ab".repeat(32)}};
test("only matching paid mainnet booking plus paid original intent count as paid",()=>{
  assert.equal(x402ReadStatus(confirmed,id,"x402-mainnet"),"paid");
  for (const state of ["PREPARED","VERIFYING","SETTLING","UNKNOWN","SETTLED","REJECTED"])
    assert.equal(x402ReadStatus({...confirmed,attempt:{status:state}},id,"x402-mainnet"),"pending",state);
  assert.equal(x402ReadStatus({...confirmed,bookingStatus:"PENDING"},id,"x402-mainnet"),"pending");
  assert.equal(x402ReadStatus({...confirmed,attempt:null,provider:null},id,"x402-mainnet"),"pending");
});
test("only committed Base Sepolia test attempts count as test paid",()=>{
  const testSnap={bookingId:id,mode:"test",currency:"ZAR",available:false,attempt:{status:"PAID"}};
  assert.equal(x402ReadStatus(testSnap,id,"x402"),"paid");
  assert.equal(x402ReadStatus({...testSnap,attempt:{status:"UNKNOWN"}},id,"x402"),"pending");
  assert.equal(x402ReadStatus({...testSnap,attempt:null},id,"x402"),"pending");
});
test("failed, pending or uncertain transfers never appear as a decline inviting another charge",()=>{
  for(const status of ["REJECTED","UNKNOWN","SETTLING"])
    assert.notEqual(x402ReadStatus({...confirmed,bookingStatus:"PENDING",attempt:{status}},id,"x402-mainnet"),"paid");
});
test("reject account/booking/network/status mismatches and malformed payloads",()=>{
  for(const bad of [{...confirmed,bookingId:"bk_other"},{...confirmed,provider:"stripe"},
   {...confirmed,attempt:{status:"COMPLETE"}},{...confirmed,attempt:false},
   {...confirmed,bookingStatus:undefined},{...confirmed,available:undefined}])
    assert.throws(()=>x402ReadStatus(bad,id,"x402-mainnet"));
  assert.throws(()=>x402ReadStatus({...confirmed,mode:"test",currency:"USD"},id,"x402"));
});
