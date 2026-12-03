import assert from "node:assert/strict";
import test from "node:test";
import { clearTransportRecovery, readTransportRecovery, saveTransportRecovery, transportRecoveryKey, type RecoveryStorage } from "../lib/ride/confirmation-recovery";

function storage(): RecoveryStorage & { values: Map<string,string> } {
  const values=new Map<string,string>();
  return {values,getItem:key=>values.get(key)??null,setItem:(key,value)=>{values.set(key,value);},removeItem:key=>{values.delete(key);}};
}
test("transport confirmation survives reload with only a scoped opaque reference",()=>{
 const browser=storage();saveTransportRecovery(browser,"customer-a","quote-123");
 assert.equal(readTransportRecovery(browser,"customer-a"),"quote-123");
 assert.equal(readTransportRecovery(browser,"customer-b"),null,"account switching must not adopt the former customer's request");
 assert.equal(browser.values.get(transportRecoveryKey("customer-a")),JSON.stringify({quoteId:"quote-123"}));
 assert.throws(()=>saveTransportRecovery(browser,"customer-a","another-quote"),/original request/);
 assert.equal(readTransportRecovery(browser,"customer-a"),"quote-123");
 clearTransportRecovery(browser,"customer-a","quote-123");assert.equal(readTransportRecovery(browser,"customer-a"),null);
});
test("recovery cannot clear another trip's reference and corrupt records block new confirmation",()=>{
 const browser=storage();saveTransportRecovery(browser,"customer-a","original");
 assert.throws(()=>clearTransportRecovery(browser,"customer-a","other"),/changed/);
 assert.equal(readTransportRecovery(browser,"customer-a"),"original");
 for(const raw of ['{"quoteId":"original","token":"secret"}','{"quoteId":"../other-user"}','null','[]','{"quoteId":1}','{']){
  browser.values.set(transportRecoveryKey("customer-a"),raw);
  assert.throws(()=>readTransportRecovery(browser,"customer-a"));
  assert.throws(()=>saveTransportRecovery(browser,"customer-a","new-reference"));
 }
});
test("unavailable or silently failing browser storage prevents confirmation from losing its recovery reference",()=>{
 const missing:RecoveryStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
 assert.throws(()=>saveTransportRecovery(missing,"customer-a","quote-123"),/could not be saved/);
 const blocked:RecoveryStorage={getItem:()=>{throw new Error("Unavailable");},setItem:()=>{},removeItem:()=>{}};
 assert.throws(()=>readTransportRecovery(blocked,"customer-a"),/Unavailable/);
 assert.throws(()=>saveTransportRecovery(blocked,"customer-a","quote-123"),/Unavailable/);
});
