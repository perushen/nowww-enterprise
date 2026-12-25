import assert from "node:assert/strict";
import test from "node:test";
const {TransportConfirmationRejected}=await import("../../lib/transport");
const {CommerceError}=await import("../../lib/agent-commerce");
const {POST}=await import("../../app/api/transport/confirm/route");
const g=globalThis as typeof globalThis & {transportConfirmationFixture:{failure:Error|null;writes:number;allowed:boolean}};
g.transportConfirmationFixture={failure:null,writes:0,allowed:true};
const req=(confirmed=true)=>new Request("https://nowww.invalid/api/transport/confirm",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({confirmed,token:"fixture"})});
test("known typed initial rejection has an explicit code",async()=>{
 for(const failure of [new TransportConfirmationRejected("No nearby Admiral"),new CommerceError("Quote expired")]){
  g.transportConfirmationFixture.failure=failure;const r=await POST(req());assert.equal(r.status,409);assert.equal((await r.json()).code,"confirmation_rejected");
 }
});
test("unknown commit or audit failure does not claim no charge",async()=>{
 g.transportConfirmationFixture.failure=Error("database acknowledgement lost");const r=await POST(req());assert.equal(r.status,503);const body=await r.json();assert.equal(body.code,"confirmation_unknown");assert.doesNotMatch(body.error,/database|nothing has been charged/i);
});
test("explicit validation does not call confirmation; successful deterministic receipt remains compatible",async()=>{
 g.transportConfirmationFixture.failure=null;g.transportConfirmationFixture.writes=0;
 const bad=await POST(req(false));assert.equal(bad.status,400);assert.equal(g.transportConfirmationFixture.writes,0);
 const ok=await POST(req());assert.equal(ok.status,200);assert.deepEqual(await ok.json(),{bookingId:"trip_fixture",paymentStatus:"UNPAID"});assert.equal(g.transportConfirmationFixture.writes,1);
});
