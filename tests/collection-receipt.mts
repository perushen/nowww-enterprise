import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true"});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;delete process.env.VERCEL_ENV;
type Row=Record<string,unknown>;
let order:Row, events:Row[],writes:number;let held=false;
let beforeWrite:(()=>void)|undefined;
let vendorReads:number,failVendorRead:boolean;
const counters={chat:0,reward:0,ledger:0,notice:0};
function reset(){
  order={id:"booking",userId:"customer",type:"GROCERY",vendorId:"store",fulfillment:"collection",status:"ARRIVED",merchantStatus:"READY",paymentStatus:"PAID",driverId:null,dispatchReady:false,aiAgentLog:{source:"noah-commerce",vendorId:"store",fulfillment:"collection"}};
  events=[];writes=0;held=false;beforeWrite=undefined;vendorReads=0;failVendorRead=false;Object.assign(counters,{chat:0,reward:0,ledger:0,notice:0});
}
reset();
Object.assign(globalThis,{collectionSyntheticCounters:counters,prisma:{
  user:{findUnique:async({where}:{where:Row})=>["customer","other"].includes(String(where.id))?{id:where.id,email:"synthetic@example.invalid",name:"Synthetic",phone:"",role:"USER",supabaseId:null}:null},
  paymentEvent:{findFirst:async()=>held?{id:"hold"}:null},
  booking:{findUnique:async({where}:{where:Row})=>where.id===order.id?structuredClone(order):null,
    updateMany:async({where,data}:{where:Row;data:Row})=>{
      beforeWrite?.();beforeWrite=undefined;
      if(!Object.entries(where).every(([k,v])=>k==="paymentEvents"?!held:order[k]===v))return {count:0};
      writes++;Object.assign(order,data);return {count:1};
    }},
  bookingEvent:{create:async({data}:{data:Row})=>{events.push(data);return data;}},
  vendor:{findUnique:async({where}:{where:Row})=>{vendorReads++;if(failVendorRead)throw Error("Synthetic notice lookup failure");return where.id==="store"?{id:"store",userId:"merchant"}:null;}},
  notification:{create:async({data}:{data:Row})=>data},
  $queryRaw:async()=>[{count:1,windowEnd:new Date(Date.now()+60000)}],
  $executeRaw:async()=>0,
}});
const {POST}=await import("../app/api/agent/collected/route");
const post=(user="customer")=>POST(new Request("https://nowww.invalid/api/agent/collected",{method:"POST",headers:{"content-type":"application/json","x-nowww-user-id":user},body:JSON.stringify({bookingId:"booking",confirmed:true})}));
test("stale metadata cannot complete a delivery, unready collection or driver-assigned order",async()=>{
  for(const state of [{fulfillment:"delivery"},{merchantStatus:"PREPARING"},{driverId:"driver"},{dispatchReady:true},{vendorId:null},{vendorId:"other-store"},{paymentStatus:"REFUNDED"}]){
    reset();Object.assign(order,state);
    assert.ok([404,409].includes((await post()).status),JSON.stringify(state));assert.equal(writes,0);assert.equal(events.length,0);
  }
});
test("concurrent collection confirmations return successful matching receipts only once",async()=>{
  reset();const results=await Promise.all([post(),post()]);
  assert.deepEqual(results.map(r=>r.status),[200,200]);assert.equal(writes,1);assert.equal(order.status,"COMPLETED");
  assert.deepEqual(events.map(e=>e.event),["COLLECTION_CONFIRMED","COMPLETED"]);
  assert.ok(order.lifecycleUpdatedAt instanceof Date);
  assert.deepEqual(await (await post()).json(),{ok:true,bookingId:"booking",status:"COMPLETED"});assert.equal(writes,1);assert.equal(vendorReads,1);
});
test("cancel/refund/mode/merchant/dispatch/assignment change at write prevents completion",async()=>{
  for(const state of [{status:"CANCELLED"},{paymentStatus:"REFUNDED"},{fulfillment:"delivery"},{vendorId:"elsewhere"},{merchantStatus:"PREPARING"},{dispatchReady:true},{driverId:"driver"}]){
    reset();beforeWrite=()=>Object.assign(order,state);assert.equal((await post()).status,409,JSON.stringify(state));assert.equal(writes,0);assert.equal(events.length,0);
  }
});
test("a completed retry must still match paid collection identity and state",async()=>{
  for(const state of [{paymentStatus:"REFUNDED"},{fulfillment:"delivery"},{merchantStatus:"PENDING"},{driverId:"driver"}]){
    reset();Object.assign(order,{status:"COMPLETED",...state});assert.ok([404,409].includes((await post()).status));assert.equal(writes,0);
  }
});
test("foreign customer cannot confirm owner collection",async()=>{
  reset();assert.equal((await post("other")).status,404);assert.equal((await post("none")).status,401);assert.equal(writes,0);
});
test("post-commit merchant-notice lookup failure does not misreport the receipt",async()=>{
  reset();failVendorRead=true;
  assert.equal((await post()).status,200);assert.equal(order.status,"COMPLETED");
  assert.equal((await post()).status,200);assert.equal(writes,1);assert.equal(vendorReads,1);
});
test("actual collection receipt and retry bind to the verified native subject",async()=>{
 reset();
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:"https://project.supabase.invalid",NEXT_PUBLIC_SUPABASE_ANON_KEY:"synthetic"});
 const {prisma}=globalThis as any;
 prisma.user.findFirst=async({where}:any)=>where.supabaseId==="sb-customer"?{id:"customer",email:"synthetic@example.invalid",name:"Synthetic",phone:"",role:"USER",supabaseId:"sb-customer"}:null;
 Object.assign(globalThis,{supabaseAuth:{fromCookies:async()=>{throw Error("Private bearer must not consult cookies")},fromToken:async()=>({id:"sb-customer",email:"synthetic@example.invalid",emailConfirmed:true})}});
 const native=()=>POST(new Request("https://nowww.invalid/api/agent/collected",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer header.payload.signature","x-nowww-auth-mode":"bearer"},body:JSON.stringify({bookingId:"booking",confirmed:true})}));
 try {
  for(const r of await Promise.all([native(),native()])){assert.equal(r.status,200);assert.equal((await r.json()).authSubject,"sb-customer")}
  assert.equal((await (await native()).json()).authSubject,"sb-customer");assert.equal(writes,1);
 } finally {delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;delete (globalThis as any).supabaseAuth;}
});

test("held collection is never confirmed even when already shown ready; race at write also blocks",async()=>{
 reset();held=true;assert.equal((await post()).status,409);assert.equal(writes,0);assert.equal(events.length,0);
 reset();beforeWrite=()=>{held=true};assert.equal((await post()).status,409);assert.equal(writes,0);
});
