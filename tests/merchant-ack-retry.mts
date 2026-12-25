import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true"});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;
let store: Row, order: Row, events: Row[], writes: number;
let beforeWrite: (() => void) | undefined;
function reset(fulfillment="delivery") {
  store={id:"store",userId:"merchant",approvalStatus:"APPROVED",proposalOnly:false,businessName:"Synthetic store"};
  order={id:"order",userId:"buyer",vendorId:"store",status:"PENDING",paymentStatus:"PAID",merchantStatus:"PENDING",fulfillment,driverId:null,dispatchReady:false,type:"GROCERY",total:10};
  events=[];writes=0;beforeWrite=undefined;
}
reset();
const match=(row:Row,where:Row):boolean=>Object.entries(where).every(([k,v])=>{
  if(k==="vendor")return match(store,(v as {is:Row}).is);
  if(v && typeof v==="object" && "notIn" in v)return !(v.notIn as unknown[]).includes(row[k]);
  return row[k]===v;
});
Object.assign(globalThis,{prisma:{
  user:{findUnique:async({where}:{where:Row})=>["merchant","buyer"].includes(String(where.id))?{id:where.id,role:where.id==="merchant"?"VENDOR":"USER",name:"Synthetic",email:"synthetic@example.invalid",phone:"",supabaseId:null}:null},
  vendor:{findUnique:async({where}:{where:Row})=>where.userId===store.userId?structuredClone(store):null},
  booking:{
    findUnique:async({where}:{where:Row})=>where.id===order.id?structuredClone(order):null,
    updateMany:async({where,data}:{where:Row;data:Row})=>{
      beforeWrite?.();beforeWrite=undefined;
      if(!match(order,where))return {count:0};
      Object.assign(order,data);writes++;return {count:1};
    },
  },
  bookingEvent:{create:async({data}:{data:Row})=>{events.push(data);return data;}},
  notification:{create:async({data}:{data:Row})=>{return data;},createMany:async()=>({count:0})},
  driver:{findMany:async()=>[]},
}});
const {POST}=await import("../app/api/vendors/orders/ack/route");
const post=(action:unknown="prepare",user="merchant")=>POST(new Request("https://nowww.invalid/api/vendors/orders/ack",{method:"POST",headers:{"content-type":"application/json","x-nowww-user-id":user},body:JSON.stringify({bookingId:"order",action})}));

test("same-stage retry is not a valid receipt once refunded, unpaid or terminal",async()=>{
  for(const state of [{status:"CANCELLED"},{status:"COMPLETED"},{paymentStatus:"REFUNDED"},{paymentStatus:"UNPAID"}]){
    reset();Object.assign(order,{merchantStatus:"PREPARING",...state});
    assert.equal((await post()).status,409);
    assert.equal(writes,0);assert.equal(events.length,0);
  }
});
test("concurrent identical prepare is idempotent, exactly one transition and audit",async()=>{
  reset();
  const results=await Promise.all([post(),post()]);
  assert.deepEqual(results.map(r=>r.status),[200,200]);
  assert.equal(writes,1);assert.equal(events.length,1);
  assert.equal(order.merchantStatus,"PREPARING");
});
test("cancel/refund/fulfilment switch or vendor suspension during the write never opens dispatch",async()=>{
  for(const change of [
    ()=>{order.status="CANCELLED";},
    ()=>{order.paymentStatus="REFUNDED";},
    ()=>{order.fulfillment="collection";},
    ()=>{store.approvalStatus="SUSPENDED";},
    ()=>{store.proposalOnly=true;},
    ()=>{store.userId="new-owner";},
  ]){
    reset();order.merchantStatus="PREPARING";beforeWrite=change;
    const result=await post("ready");
    assert.ok([403,404,409].includes(result.status));
    assert.equal(writes,0);assert.equal(events.length,0);assert.equal(order.dispatchReady,false);
  }
});
test("collection cannot overwrite an already advanced trip or unknown mode",async()=>{
  reset("collection");order.status="ARRIVED";order.merchantStatus="PENDING";
  assert.equal((await post()).status,409);assert.equal(writes,0);
  reset("unknown");assert.equal((await post()).status,409);assert.equal(writes,0);
});
test("collection and delivery advance once with exact repeated receipts",async()=>{
  for(const mode of ["collection","delivery"]){
    reset(mode);
    assert.equal((await post()).status,200);
    assert.equal((await post()).status,200);
    assert.equal(writes,1);assert.equal(events.length,1);
    const result=await post("ready");assert.equal(result.status,200);assert.deepEqual(await result.json(),{ok:true});
    assert.equal((await post("ready")).status,200);
    assert.equal(writes,2);assert.equal(order.dispatchReady,mode==="delivery");
    assert.equal(order.status,mode==="collection"?"ARRIVED":"PENDING");
    assert.equal(events.length,mode==="collection"?2:3);
    assert.equal((await post()).status,409);
  }
});
test("explicit invalid action and other actor don't mutate",async()=>{
  reset();
  for(const action of ["",null,false,0,"unknown"])assert.equal((await post(action)).status,400);
  assert.equal((await post("prepare","buyer")).status,403);
  assert.equal((await post("prepare","nobody")).status,401);
  assert.equal(writes,0);
});

test("ready retry follows a real claim, never an inconsistent dispatch state",async()=>{
  reset();await post();await post("ready");
  Object.assign(order,{status:"ASSIGNED",driverId:"driver"});
  assert.equal((await post("ready")).status,200);
  assert.equal(writes,2);assert.equal(events.length,3);
  for(const invalid of [
    {status:"PENDING",driverId:null,dispatchReady:false},
    {status:"ASSIGNED",driverId:null,dispatchReady:true},
    {status:"PENDING",driverId:"driver",dispatchReady:true},
  ]){
    Object.assign(order,invalid);
    assert.equal((await post("ready")).status,409);
    assert.equal(writes,2);
  }
});
test("concurrent ready opens dispatch once and retains one audit pair",async()=>{
  reset();await post();
  const results=await Promise.all([post("ready"),post("ready")]);
  assert.deepEqual(results.map(r=>r.status),[200,200]);
  assert.equal(writes,2);assert.deepEqual(events.map(e=>e.event),["MERCHANT_PREPARING","MERCHANT_READY","DISPATCH_OPENED"]);
});
