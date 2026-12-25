import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true",PAYMENT_PROVIDER:"stripe",STRIPE_SECRET_KEY:"sk_test_fixture",NOAH_QUOTE_SECRET:"local-only-".repeat(5),NOWWW_PILOT_MERCHANT_SCOPE:"all"});
delete process.env.VERCEL_ENV;delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
type Row=Record<string,unknown>&{id:string};
const bookings=new Map<string,Row>(),events=new Map<string,Row>(),lines=new Map<string,Row>();
let failEvent=false,lostCommit=false,available=true,price=20,transactionCount=0,shortSnapshot=false;
const unique=()=>Object.assign(new Error("Unique conflict"),{code:"P2002"});
function insert(table:Map<string,Row>,row:Row){if(table.has(row.id))throw unique();table.set(row.id,structuredClone(row));return table.get(row.id)!}
const base={
 user:{findUnique:async({where}:{where:{id?:string}})=>where.id==="owner"?{id:"owner",email:"owner@fixture.invalid",phone:"fixture",name:"Fixture owner",role:"USER",supabaseId:null}:null},
 booking:{
  findUnique:async({where}:{where:{id:string}})=>bookings.get(where.id)??null,
  create:async({data}:{data:Row})=>insert(bookings,{status:"PENDING",paymentStatus:"UNPAID",vendorId:null,dropoff:null,...data}),
  upsert:async({where,create}:{where:{id:string};create:Row})=>bookings.get(where.id)??insert(bookings,{status:"PENDING",paymentStatus:"UNPAID",vendorId:null,dropoff:null,...create}),
 },
 bookingEvent:{create:async({data}:{data:Row})=>{if(failEvent)throw Error("Synthetic audit write failed");return insert(events,{...data,id:data.id??"legacy_event_"+events.size})}},
 orderLine:{findMany:async({where}:{where:{bookingId:string}})=>[...lines.values()].filter(line=>line.bookingId===where.bookingId),createMany:async({data,skipDuplicates}:{data:Row[];skipDuplicates?:boolean})=>{let count=0;for(const row of data){if(skipDuplicates&&lines.has(row.id))continue;insert(lines,row);count++}return {count:shortSnapshot?0:count}}},
 driver:{findMany:async()=>available?[{id:"driver",currentLat:-30.2,currentLng:30.8,locationUpdatedAt:new Date(),locationAccuracy:5}]:[]},
 product:{findMany:async()=>available?[{id:"bread",name:"Fixture bread",price,priceConfirmed:true,available:true,category:"Grocery",vendorId:"shop",vendor:{id:"shop",businessName:"Fixture shop",services:["GROCERY"],proposalOnly:false}}]:[]},
};
let tail=Promise.resolve();
const restore=(table:Map<string,Row>,old:Map<string,Row>)=>{table.clear();for(const [key,value] of old)table.set(key,value)};
const db={...base,$queryRaw:async()=>[{count:1,windowEnd:new Date(Date.now()+60000)}],$executeRaw:async()=>0,$transaction:async(fn:(tx:typeof base)=>Promise<unknown>)=>{
 const old=tail;let release!:()=>void;tail=new Promise<void>(r=>{release=r});await old;transactionCount++;
 const snapshots=[new Map(bookings),new Map(events),new Map(lines)];let result;
 try{result=await fn(base)}catch(e){restore(bookings,snapshots[0]);restore(events,snapshots[1]);restore(lines,snapshots[2]);release();throw e}
 release();if(lostCommit){lostCommit=false;throw Error("Commit acknowledgement lost")}return result;
}};
Object.assign(globalThis,{prisma:db});
const {confirmTransport,signTransport}=await import("../lib/transport");
const {confirmQuote,prepareQuote,signQuote}=await import("../lib/agent-commerce");
const transportRoute=await import("../app/api/transport/confirm/route");
const commerceRoute=await import("../app/api/agent/confirm/route");
const pickup={address:"Fixture pickup",lat:-30.2,lng:30.8},dropoff={address:"Fixture destination",lat:-30.22,lng:30.82};
const transport=(id:string,service:"RIDE"|"DELIVERY"="RIDE")=>({id,kind:"transport" as const,service,userId:"owner",productId:"go",testMode:true,totalCents:10000,availableDrivers:1,expiresAt:Date.now()+60000,pickup,dropoff,route:{distanceKm:8,durationMin:15,geometry:{type:"LineString" as const,coordinates:[[30.8,-30.2],[30.82,-30.22]] as [number,number][]}}});
const eventCount=(id:string)=>[...events.values()].filter(e=>e.bookingId===id&&e.event==="CREATED").length;
const reset=()=>{bookings.clear();events.clear();lines.clear();failEvent=false;lostCommit=false;available=true;price=20;transactionCount=0;shortSnapshot=false};
test("transport creates booking and audit atomically; event failure rolls back booking",async()=>{
 reset();const q=transport("tx1");failEvent=true;await assert.rejects(confirmTransport(q),/audit write failed/);assert.equal(bookings.size,0);assert.equal(events.size,0);
 failEvent=false;const result=await confirmTransport(q);assert.equal(result.id,"trip_tx1");assert.equal(eventCount(result.id),1);assert.equal(result.paymentStatus,"UNPAID");assert.equal(transactionCount,2);
});
test("two concurrent transport confirmations converge on exactly one original booking and creation event",async()=>{
 reset();const q=transport("tx2","DELIVERY");const [a,b]=await Promise.all([confirmTransport(q),confirmTransport(q)]);assert.equal(a.id,b.id);assert.equal(bookings.size,1);assert.equal(eventCount(a.id),1);assert.equal(a.totalCents,b.totalCents);assert.equal(a.pickupCode,b.pickupCode);assert.equal(a.otpCode,b.otpCode);assert.notEqual(a.pickupCode,null);
});
test("transport lost commit acknowledgement remains unknown; exact retry recovers without another audit or mutation",async()=>{
 reset();const q=transport("tx3");lostCommit=true;await assert.rejects(confirmTransport(q),/Commit acknowledgement lost/);assert.equal(bookings.size,1);assert.equal(eventCount("trip_tx3"),1);const before=transactionCount;
 available=false;const recovered=await confirmTransport(q);assert.equal(recovered.id,"trip_tx3");assert.equal(transactionCount,before);assert.equal(eventCount(recovered.id),1);
});
test("transport conflicting deterministic ID is not a valid receipt even with the same owner",async()=>{
 reset();const q=transport("tx4");await confirmTransport(q);const row=bookings.get("trip_tx4")!;
 row.totalCents=1;await assert.rejects(confirmTransport(q),/original request|unable|unavailable/i);assert.equal(eventCount("trip_tx4"),1);
});
test("commerce booking snapshot and CREATED event roll back together on audit fault",async()=>{
 reset();const q=await prepareQuote("owner",[{productId:"bread",quantity:2}]);failEvent=true;await assert.rejects(confirmQuote(q),/audit write failed/);assert.equal(bookings.size,0);assert.equal(lines.size,0);assert.equal(events.size,0);
 failEvent=false;const result=await confirmQuote(q);assert.equal(result.totalCents,4000);assert.equal(lines.size,1);assert.equal(eventCount(result.id),1);
});
test("same-commerce quote retries across concurrent callers preserve original immutable amount, lines and audit",async()=>{
 reset();const q=await prepareQuote("owner",[{productId:"bread",quantity:2}]);const [a,b]=await Promise.all([confirmQuote(q),confirmQuote(q)]);assert.equal(a.id,b.id);assert.equal(lines.size,1);assert.equal(eventCount(a.id),1);price=90;const recovered=await confirmQuote(q);assert.equal(recovered.totalCents,4000);assert.equal(eventCount(a.id),1);
});
test("commerce conflicting same-owner row cannot be treated as the approved basket",async()=>{
 reset();const q=await prepareQuote("owner",[{productId:"bread",quantity:2}]);const first=await confirmQuote(q);bookings.get(first.id)!.vendorId="other-shop";await assert.rejects(confirmQuote(q),/original request|unavailable/i);assert.equal(eventCount(first.id),1);
});

function post(path:string,token:string){return new Request("https://nowww.invalid"+path,{method:"POST",headers:{"content-type":"application/json","x-nowww-user-id":"owner"},body:JSON.stringify({confirmed:true,token})});}
test("actual transport and commerce HTTP handlers keep unknown acknowledgement distinct and recover the original exact receipt",async()=>{
 for(const kind of ["transport","commerce"]){
  reset();const q=kind==="transport"?transport("http-"+kind):await prepareQuote("owner",[{productId:"bread",quantity:2}]);
  const path=kind==="transport"?"/api/transport/confirm":"/api/agent/confirm";const route=kind==="transport"?transportRoute:commerceRoute;
  const token=kind==="transport"?signTransport(q as ReturnType<typeof transport>):signQuote(q as Awaited<ReturnType<typeof prepareQuote>>);
  const expected=(kind==="transport"?"trip_":"noah_")+q.id;
  failEvent=true;let r=await route.POST(post(path,token));assert.equal(r.status,503);assert.equal((await r.json()).code,"confirmation_unknown");assert.equal(bookings.size,0);assert.equal(events.size,0);assert.equal(lines.size,0);
  failEvent=false;lostCommit=true;r=await route.POST(post(path,token));assert.equal(r.status,503);assert.equal((await r.json()).code,"confirmation_unknown");assert.equal(eventCount(expected),1);
  r=await route.POST(post(path,token));assert.equal(r.status,200);assert.deepEqual(await r.json(),{bookingId:expected,paymentStatus:"UNPAID"});assert.equal(eventCount(expected),1);assert.equal(bookings.size,1);
 }
});

test("exact JSONB field ordering and mutable progress do not invalidate the original receipt; terminal rows never look new",async()=>{
 reset();const q=transport("json-order");const result=await confirmTransport(q);
 const row=bookings.get(result.id)!;row.pickup={lng:q.pickup.lng,address:q.pickup.address,lat:q.pickup.lat};
 row.aiAgentLog={...(row.aiAgentLog as Row),payment:{mode:"test"}};row.status="ASSIGNED";row.paymentStatus="PAID";
 assert.equal((await confirmTransport(q)).id,result.id);assert.equal(eventCount(result.id),1);
 row.status="COMPLETED";await assert.rejects(confirmTransport(q),/original request/);
 assert.equal(eventCount(result.id),1);
});

test("commerce retry refuses a damaged or missing persisted immutable line, not reconstructed from catalogue",async()=>{
 reset();const q=await prepareQuote("owner",[{productId:"bread",quantity:2}]);const result=await confirmQuote(q);const line=lines.get(result.id+":line:0")!;line.unitCents=1;
 await assert.rejects(confirmQuote(q),/original request snapshot/);lines.clear();await assert.rejects(confirmQuote(q),/original request snapshot/);assert.equal(eventCount(result.id),1);assert.equal(bookings.size,1);assert.equal(lines.size,0);
});

test("partial order-line write result rolls back creation instead of granting checkout",async()=>{
 reset();const q=await prepareQuote("owner",[{productId:"bread",quantity:2}]);shortSnapshot=true;await assert.rejects(confirmQuote(q),/snapshot did not commit/);assert.equal(bookings.size,0);assert.equal(lines.size,0);assert.equal(events.size,0);
});
test("new transport without an eligible Admiral is a definite prewrite rejection, never a created order",async()=>{
 reset();available=false;const q=transport("unavailable");const r=await transportRoute.POST(post("/api/transport/confirm",signTransport(q)));assert.equal(r.status,409);assert.equal((await r.json()).code,"confirmation_rejected");assert.equal(transactionCount,0);assert.equal(bookings.size,0);assert.equal(events.size,0);
});
