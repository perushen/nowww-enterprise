import assert from "node:assert/strict";
import test from "node:test";
import {build} from "esbuild";
import {fileURLToPath} from "node:url";
const result=await build({entryPoints:[fileURLToPath(new URL("../mobile/src/noah-recovery.ts",import.meta.url))],bundle:true,platform:"node",format:"iife",globalName:"recovery",write:false,plugins:[{name:"synthetic-storage",setup(b){
 b.onResolve({filter:/^(react-native|expo-secure-store)$/},a=>({path:a.path,namespace:"fixture"}));
 b.onLoad({filter:/.*/,namespace:"fixture"},a=>({loader:"js",contents:a.path==="react-native"?"export const Platform={OS:fixture.platform};":"export const WHEN_UNLOCKED_THIS_DEVICE_ONLY=1;export const getItemAsync=(k)=>fixture.read(k);export const setItemAsync=(k,v)=>fixture.write(k,v);export const deleteItemAsync=(k)=>fixture.remove(k);"}));
}}]});
function harness(){
 const records=new Map<string,string>();
 const fixture={platform:"android",read:async(k:string)=>records.get(k)??null,write:async(k:string,v:string)=>{records.set(k,v)},remove:async(k:string)=>{records.delete(k)}};
 const api=new Function("fixture",result.outputFiles[0].text+"\nreturn recovery;")(fixture);
 return {records,fixture,api};
}
test("two same-quote submissions contend; no second owner or kind is blocked",async()=>{
 const f=harness();const a=await Promise.all([f.api.reserveNativeRecovery("A","commerce","q1",()=>true),f.api.reserveNativeRecovery("A","commerce","q1",()=>true)]);
 assert.deepEqual(a.map(x=>x.acquired),[true,false]);assert.deepEqual(await f.api.loadNativeRecovery("A","commerce"),{quoteId:"q1"});
 assert.equal((await f.api.reserveNativeRecovery("B","commerce","q1",()=>true)).acquired,true);
 assert.equal((await f.api.reserveNativeRecovery("A","transport","q2",()=>true)).acquired,true);
 assert.equal(f.records.get("noah.pending.A"),'{"quoteId":"q1"}');assert.equal(f.records.get("transport.pending.A"),'{"quoteId":"q2"}');
});
test("malformed marker and failed write-readback do not grant write permission",async()=>{
 const f=harness();f.records.set("noah.pending.A",'{"quoteId":"q1","token":"secret"}');await assert.rejects(f.api.reserveNativeRecovery("A","commerce","q2",()=>true));
 f.records.clear();f.fixture.write=async()=>{};await assert.rejects(f.api.reserveNativeRecovery("A","commerce","q2",()=>true));assert.equal(f.records.size,0);
});
test("retired account cannot reserve or delete; reference survives a queued late write",async()=>{
 const f=harness();let current=true;let finish!:()=>void,started!:()=>void;
 const entered=new Promise<void>(r=>{started=r});const wait=new Promise<void>(r=>{finish=r});
 f.fixture.write=async(k,v)=>{started();await wait;f.records.set(k,v)};
 const pending=f.api.reserveNativeRecovery("A","transport","q1",()=>current);await entered;current=false;finish();await assert.rejects(pending);
 assert.deepEqual(await f.api.loadNativeRecovery("A","transport"),{quoteId:"q1"});
 await assert.rejects(f.api.clearNativeRecovery("A","transport","q1",()=>current));
 assert.deepEqual(await f.api.loadNativeRecovery("A","transport"),{quoteId:"q1"});
});
test("compare-before-clear preserves changed/missing marker, and verifies deletion",async()=>{
 const f=harness();await f.api.reserveNativeRecovery("A","commerce","q1",()=>true);f.records.set("noah.pending.A",'{"quoteId":"q2"}');
 await assert.rejects(f.api.clearNativeRecovery("A","commerce","q1",()=>true));assert.deepEqual(await f.api.loadNativeRecovery("A","commerce"),{quoteId:"q2"});
 f.fixture.remove=async()=>{};await assert.rejects(f.api.clearNativeRecovery("A","commerce","q2",()=>true));
 f.fixture.remove=async k=>{f.records.delete(k)};await f.api.clearNativeRecovery("A","commerce","q2",()=>true);assert.equal(await f.api.loadNativeRecovery("A","commerce"),null);
 await assert.rejects(f.api.clearNativeRecovery("A","commerce","q2",()=>true));
});
test("RN-web serializes across separate module instances with an origin lock; absent lock fails closed",async()=>{
 const records=new Map<string,string>();let tail=Promise.resolve();
 const storage={getItem:(key:string)=>records.get(key)??null,setItem:(key:string,value:string)=>{records.set(key,value)},removeItem:(key:string)=>{records.delete(key)}};
 const locks={request:(_key:string,fn:()=>Promise<unknown>)=>{const task=tail.then(fn);tail=task.then(()=>{},()=>{});return task}};
 const make=(navigator:unknown)=>new Function("fixture","localStorage","navigator",result.outputFiles[0].text+"\nreturn recovery;")({platform:"web"},storage,navigator);
 const a=make({locks}),b=make({locks});const outcomes=await Promise.all([a.reserveNativeRecovery("A","commerce","q1",()=>true),b.reserveNativeRecovery("A","commerce","q2",()=>true)]);
 assert.equal(outcomes.filter(x=>x.acquired).length,1);assert.deepEqual(await a.loadNativeRecovery("A","commerce"),{quoteId:"q1"});
 await assert.rejects(make({}).reserveNativeRecovery("B","commerce","q1",()=>true));assert.equal(records.has("noah.pending.B"),false);
});
test("actual native entry points persist before confirm and self-read before clear",async()=>{
 const {readFileSync}=await import("node:fs");
 for(const path of ["mobile/app/ride.tsx","mobile/src/useNoah.ts"]){
  const s=readFileSync(new URL("../"+path,import.meta.url),"utf8");
  assert.match(s,/reserveNativeRecovery\(/);assert.match(s,/saved\.acquired/);assert.match(s,/readNativeConfirmation\(/);assert.match(s,/clearNativeRecovery\(/);assert.match(s,/!confirmed\s*&&\s*nativeInitialRejection/);
 }
});
