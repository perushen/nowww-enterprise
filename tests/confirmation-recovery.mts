import assert from "node:assert/strict";
import test from "node:test";
import { confirmationRecoveryKey, readConfirmation, reserveConfirmation, recoverConfirmation, releaseRejectedConfirmation, definiteInitialRejection } from "../lib/confirmation-recovery";
const origin="https://nowww.invalid",owner="owner-a";
const key=confirmationRecoveryKey(owner,"commerce");
function fixture(){
 const records=new Map<string,string>();let lock=Promise.resolve();let current=true;
 const storage={getItem:(k:string)=>records.get(k)??null,setItem:(k:string,v:string)=>{records.set(k,v)},removeItem:(k:string)=>{records.delete(k)}};
 const exclusive=async<T,>(_key:string,action:()=>T|Promise<T>):Promise<T>=>{const result=lock.then(action);lock=result.then(()=>{},()=>{});return result};
 return {records,storage,exclusive,retire:()=>{current=false},context:{key,owner,kind:"commerce" as const,origin,storage,exclusive,isCurrent:()=>current}};
}
const reply=(p:string,data:unknown,status=200,over:object={})=>({status,url:origin+p,redirected:false,headers:new Headers({"content-type":"application/json"}),json:async()=>data,...over}) as Response;
const booking={id:"noah_q1",userId:owner,type:"GROCERY",status:"PENDING",paymentStatus:"UNPAID",total:30,createdAt:"2026-12-24T10:00:00Z"};
const self={scope:"self",ownerId:owner,authSubject:"subject-a",booking};
test("cart and Noah share same owner marker; transport ride and parcel share separate owner marker",()=>{
 assert.equal(key,"noah-order-recovery:owner-a");assert.equal(confirmationRecoveryKey(owner,"transport"),"nowww-transport-recovery:owner-a");
 assert.notEqual(key,confirmationRecoveryKey("owner-b","commerce"));assert.throws(()=>confirmationRecoveryKey("","commerce"));
});
test("exclusive reserve permits only one competing confirmation; reload keeps original",async()=>{
 const f=fixture();assert.equal(readConfirmation(f.context),null);
 const result=await Promise.allSettled([reserveConfirmation(f.context,"q1"),reserveConfirmation(f.context,"q2")]);
 assert.equal(result.filter(x=>x.status==="fulfilled").length,1); assert.equal(readConfirmation(f.context),"q1");
 assert.equal(f.records.get(key),'{"quoteId":"q1"}');await assert.rejects(reserveConfirmation(f.context,"q3"));
});
test("corrupt storage, write failure or retired owner never permit a confirmation",async()=>{
 const f=fixture();f.records.set(key,'{"quoteId":"q1","token":"secret"}');assert.throws(()=>readConfirmation(f.context));await assert.rejects(reserveConfirmation(f.context,"q2"));
 f.records.clear();f.storage.setItem=()=>{};await assert.rejects(reserveConfirmation(f.context,"q1"));
 f.retire();await assert.rejects(reserveConfirmation(f.context,"q1"));
});
test("only exact own direct booking proves original; missing, malformed, foreign and redirects retain marker",async()=>{
 const f=fixture();await reserveConfirmation(f.context,"q1");
 for(const [data,status,over] of [[{},404,{}],[self,202,{}],[{...self,ownerId:"other"},200,{}],[{...self,booking:{...booking,id:"wrong"}},200,{}],[self,200,{redirected:true}],[{...self,authSubject:null},200,{}]] as const){
  await assert.rejects(recoverConfirmation(f.context,"q1",async p=>reply(p,data,status,over)));assert.equal(readConfirmation(f.context),"q1");
 }
 assert.equal(await recoverConfirmation(f.context,"q1",async p=>{assert.equal(p,"/api/bookings/noah_q1?scope=self");return reply(p,self)}),"noah_q1");
 assert.equal(readConfirmation(f.context),null);
});
test("late recovery cannot retire changed reference or superseded account",async()=>{
 const f=fixture();await reserveConfirmation(f.context,"q1");
 await assert.rejects(recoverConfirmation(f.context,"q1",async p=>{f.records.set(key,'{"quoteId":"q2"}');return reply(p,self)}));assert.equal(readConfirmation(f.context),"q2");
 f.records.set(key,'{"quoteId":"q1"}');
 await assert.rejects(recoverConfirmation(f.context,"q1",async p=>{f.retire();return reply(p,self)}));assert.equal(f.records.get(key),'{"quoteId":"q1"}');
});
test("transport uses trip id; an ambiguous 409/503 is never an empty result",async()=>{
 const f=fixture();const context={...f.context,kind:"transport" as const,key:confirmationRecoveryKey(owner,"transport")};
 await reserveConfirmation(context,"q1");await assert.rejects(recoverConfirmation(context,"q1",async p=>reply(p,self,409)));assert.equal(readConfirmation(context),"q1");
 assert.equal(await recoverConfirmation(context,"q1",async p=>reply(p,{...self,booking:{...booking,id:"trip_q1",type:"RIDE"}})),"trip_q1");
});
test("only direct initial pre-write validation rejection releases exact marker; changed marker survives",async()=>{
 const f=fixture();await reserveConfirmation(f.context,"q1");const p="/api/agent/confirm";
 assert.equal(definiteInitialRejection(reply(p,{error:"bad"},400),origin+p),true);
 for(const status of [202,404,409,500,503])assert.equal(definiteInitialRejection(reply(p,{},status),origin+p),false);
 assert.equal(definiteInitialRejection(reply(p,{},400,{redirected:true}),origin+p),false);
 assert.equal(definiteInitialRejection(reply(p,{},409),origin+p,{code:"confirmation_rejected"}),true);
 assert.equal(definiteInitialRejection(reply(p,{},409,{redirected:true}),origin+p,{code:"confirmation_rejected"}),false);
 f.records.set(key,'{"quoteId":"q2"}');await assert.rejects(releaseRejectedConfirmation(f.context,"q1"));assert.equal(readConfirmation(f.context),"q2");
 await releaseRejectedConfirmation(f.context,"q2");assert.equal(readConfirmation(f.context),null);
});

test("all web entry points reserve before confirmation and recover before navigation",async()=>{
 const {readFileSync}=await import("node:fs");
 for(const path of ["app/order/page.tsx","components/agent/commerce-basket.tsx","components/ride/transport-request.tsx"]){
  const text=readFileSync(new URL("../"+path,import.meta.url),"utf8");
  assert.match(text,/useConfirmationRecovery\(/);assert.match(text,/await recovery\.reserve\(/);assert.match(text,/await recovery\.recover\(/);assert.match(text,/definiteInitialRejection\(/);
 }
 const transport=readFileSync(new URL("../components/ride/transport-request.tsx",import.meta.url),"utf8");assert.match(transport,/routeDraftKey="nowww-route-"\+service\+":owner:"/);assert.match(transport,/draft\.owner!==userId/);
});
