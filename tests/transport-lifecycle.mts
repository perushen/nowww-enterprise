import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true"});delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
type Row=Record<string,unknown>;
const pickup={address:"Pickup",lat:-33.92,lng:18.42},dropoff={address:"Destination",lat:-33.93,lng:18.45};
let booking:Row,drivers:Row[];
let beforeDriverLock:(()=>void)|null=null;
const ledger:Row[]=[];
const auditTrail:Row[]=[];
// No live offers by default: a job with no wave outstanding is open to any
// eligible driver, which is what these lifecycle tests exercise.
let dispatchOffers:Row[]=[];
function reset(type="RIDE") {beforeDriverLock=null;ledger.length=0;auditTrail.length=0;dispatchOffers=[];booking={id:"job",userId:"customer",type,paidAt:new Date(),createdAt:new Date(),totalCents:10000,total:100,currency:"zar",status:"PENDING",paymentStatus:"PAID",fulfillment:"delivery",dispatchReady:true,driverId:null,pickup,dropoff,otpCode:"123456",pickupCode:"654321",otpAttempts:0,otpVerified:false,pickupVerified:false,lifecycleUpdatedAt:new Date(Date.now()-120000),aiAgentLog:{productId:"go",testMode:true}};drivers=["a","b"].map(id=>({id,userId:id,status:"ONLINE",approvalStatus:"APPROVED",rideProduct:"go",currentLat:pickup.lat,currentLng:pickup.lng,locationUpdatedAt:new Date(),locationAccuracy:10,user:{name:id}}));}
reset();
function match(row:Row,where:Row):boolean {return Object.entries(where).every(([key,value])=>{if(key==="bookings")return !(booking.driverId===row.id&&["ASSIGNED","IN_PROGRESS","ARRIVED"].includes(String(booking.status)));if(value instanceof Date)return (row[key] as Date)?.getTime()===value.getTime();if(value&&typeof value==="object"){const op=value as Row;if("lt"in op)return Number(row[key])<Number(op.lt);if("lte"in op)return Number(row[key])<=Number(op.lte);if("in"in op)return (op.in as unknown[]).includes(row[key]);return false;}return row[key]===value;});}
function apply(row:Row,data:Row){for(const [key,value]of Object.entries(data))row[key]=value&&typeof value==="object"&&"increment"in value?Number(row[key])+Number((value as Row).increment):value;}
const db={onboardingDocument:{findMany:async()=>[]},pushDevice:{findMany:async()=>[]},vendor:{findUnique:async()=>({id:"store",userId:"merchant"})},user:{findUnique:async({where}:{where:Row})=>({id:where.id,email:String(where.id)+"@test.invalid",name:String(where.id),phone:"+27821111111",role:where.id==="customer"?"USER":where.id==="merchant"?"VENDOR":"DRIVER"})},driver:{findUnique:async({where}:{where:Row})=>drivers.find(d=>match(d,where))||null,updateMany:async({where,data}:{where:Row;data:Row})=>{beforeDriverLock?.();beforeDriverLock=null;const found=drivers.filter(d=>match(d,where));found.forEach(d=>apply(d,data));return {count:found.length};},update:async({where,data}:{where:Row;data:Row})=>{const d=drivers.find(d=>match(d,where))!;apply(d,data);return d;}},booking:{findUnique:async()=>structuredClone({...booking,orderLines:[],driver:drivers.find(d=>d.id===booking.driverId)||null}),findUniqueOrThrow:async()=>structuredClone(booking),updateMany:async({where,data}:{where:Row;data:Row})=>{if(!match(booking,where))return {count:0};apply(booking,data);return {count:1};}},notification:{create:async({data}:{data:Row})=>data},ledgerEntry:{createMany:async({data}:{data:Row[]})=>{ledger.push(...data);return {count:data.length};},findMany:async()=>structuredClone(ledger)},bookingEvent:{create:async({data}:{data:Row})=>{auditTrail.push(data);return data;},findFirst:async()=>null},dispatchOffer:{findMany:async({where}:{where:Row})=>structuredClone(dispatchOffers.filter(offer=>(!where.status||offer.status===where.status)&&(!(where.expiresAt as Row|undefined)?.gt||(offer.expiresAt as Date)>(where.expiresAt as {gt:Date}).gt))),createMany:async({data}:{data:Row[]})=>{dispatchOffers.push(...data);return {count:data.length};},updateMany:async()=>({count:0})}};
// Serialize transactions and restore state on failure. This exercises handler decisions, not PostgreSQL isolation.
let tail=Promise.resolve();const transaction=async(fn:(tx:typeof db)=>Promise<unknown>)=>{const previous=tail;let release!:()=>void;tail=new Promise<void>(r=>{release=r;});await previous;const snapshot=structuredClone({booking,drivers});try{return await fn(db);}catch(e){booking=snapshot.booking;drivers=snapshot.drivers;throw e;}finally{release();}};
Object.assign(globalThis,{prisma:{...db,$transaction:transaction}});
const jobs=await import("../app/api/drivers/jobs/route");const otp=await import("../app/api/bookings/[id]/otp/route");
const {resetRateLimits}=await import("../lib/rate-limit");
const req=(actor:string,body:Row)=>new Request("https://nowww.invalid/api/drivers/jobs",{method:"POST",headers:{"content-type":"application/json","x-nowww-user-id":actor},body:JSON.stringify(body)});
const act=(actor:string,action:string,code?:string)=>jobs.POST(req(actor,{bookingId:"job",action,otp:code}));
function gps(actor:string,point=pickup){Object.assign(drivers.find(d=>d.id===actor)!,{currentLat:point.lat,currentLng:point.lng,locationUpdatedAt:new Date()});}
test("concurrent claims produce one assignment and roll back the losing driver's status",async()=>{reset();const result=await Promise.all([act("a","accept"),act("b","accept")]);assert.deepEqual(result.map(r=>r.status).sort(),[200,409]);assert.equal(drivers.filter(d=>d.status==="BUSY").length,1);assert.ok(["a","b"].includes(String(booking.driverId)));});
test("rides require paid assignment, pickup code, destination GPS and ordered stages",async()=>{reset();booking.paymentStatus="UNPAID";assert.equal((await act("a","accept")).status,409);assert.equal(drivers[0].status,"ONLINE");booking.paymentStatus="PAID";assert.equal((await act("a","accept")).status,200);assert.equal((await act("b","start","123456")).status,403);assert.equal((await act("a","arrive")).status,409);assert.equal((await act("a","start","000000")).status,400);assert.equal(booking.otpAttempts,1);assert.equal((await act("a","start","123456")).status,200);assert.equal(booking.pickupVerified,true);assert.equal((await act("a","arrive")).status,409);gps("a",dropoff);assert.equal((await act("a","arrive")).status,200);assert.equal((await act("a","complete")).status,200);assert.equal(booking.status,"COMPLETED");assert.equal(drivers[0].status,"ONLINE");assert.equal((await act("a","complete")).status,409);
 // Completing the trip releases the held fare and pays the driver their share.
 const earning=ledger.find(e=>String(e.reference).endsWith(":driver-earning"));
 assert.equal(earning?.amountCents,-8000);assert.equal(earning?.driverId,"a");
 assert.equal(ledger.reduce((sum,e)=>sum+Number(e.amountCents),0),0,"the completion split must balance");});
test("parcel pickup and recipient codes are separate and never returned to the driver",async()=>{reset("DELIVERY");const claim=await act("a","accept");const payload=await claim.json();assert.equal(claim.status,200,JSON.stringify(payload));assert.equal(payload.booking.otpCode,undefined);assert.equal(payload.booking.pickupCode,undefined);assert.equal((await act("a","start","123456")).status,400);assert.equal((await act("a","start","654321")).status,200);gps("a",dropoff);assert.equal((await act("a","arrive")).status,200);assert.equal((await act("a","complete","654321")).status,400);assert.equal((await act("a","complete","123456")).status,200);});
test("standalone OTP verification cannot bypass the lifecycle and wrong codes lock after five attempts",async()=>{reset();await act("a","accept");assert.equal((await otp.POST(req("a",{action:"verify",code:"123456"}),{params:Promise.resolve({id:"job"})})).status,409);assert.equal(booking.otpVerified,false);for(let i=0;i<5;i++)assert.equal((await act("a","start","000000")).status,400);assert.equal((await act("a","start","123456")).status,429);});
test("unready, stale and wrong vehicle claims cannot reserve a driver",async()=>{reset();booking.dispatchReady=false;assert.equal((await act("a","accept")).status,409);assert.equal(drivers[0].status,"ONLINE");booking.dispatchReady=true;drivers[0].locationUpdatedAt=new Date(Date.now()-100000);assert.equal((await act("a","accept")).status,409);gps("a");drivers[0].rideProduct="xl";assert.equal((await act("a","accept")).status,409);});

test("code recovery is rate-limited atomically and cannot reset completed stages",async()=>{reset("DELIVERY");await act("a","accept");booking.lifecycleUpdatedAt=new Date(Date.now()-120000);const ctx={params:Promise.resolve({id:"job"})};const results=await Promise.all([otp.POST(req("customer",{action:"resend",stage:"pickup"}),ctx),otp.POST(req("customer",{action:"resend",stage:"pickup"}),ctx)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,429]);assert.match(String(booking.pickupCode),/^\d{6}$/);assert.equal(booking.otpAttempts,0);booking.pickupVerified=true;assert.equal((await otp.POST(req("customer",{action:"resend",stage:"pickup"}),ctx)).status,409);});
test("merchant pickup code renewal is not available to the customer or driver",async()=>{reset("DELIVERY");booking.vendorId="store";const ctx={params:Promise.resolve({id:"job"})};assert.equal((await otp.POST(req("customer",{action:"resend",stage:"pickup"}),ctx)).status,403);assert.equal((await otp.POST(req("merchant",{action:"resend",stage:"pickup"}),ctx)).status,200);assert.equal((await otp.POST(req("merchant",{action:"resend",stage:"delivery"}),ctx)).status,403);});


test("a driver reached by a widened dispatch wave can accept beyond 15 km", async () => {
 reset();
 drivers[0].currentLat=pickup.lat+0.18;
 dispatchOffers=[{driverId:"a",status:"OFFERED",expiresAt:new Date(Date.now()+45000),wave:2}];
 assert.equal((await act("a","accept")).status,200);
 assert.equal(booking.driverId,"a");
 reset();
 drivers[0].currentLat=pickup.lat+0.3;
 assert.equal((await act("a","accept")).status,409);
 assert.equal(drivers[0].status,"ONLINE");
});


test("an exclusive wave opened during a claim is rechecked under the booking lock", async () => {
 reset();
 beforeDriverLock=()=>{dispatchOffers=[{driverId:"b",status:"OFFERED",expiresAt:new Date(Date.now()+45000),wave:1}];};
 const result=await act("a","accept");
 assert.equal(result.status,409);
 assert.equal(booking.driverId,null);
 assert.equal(booking.status,"PENDING");
 assert.equal(drivers[0].status,"ONLINE","losing claim releases its driver lock");
});

test("claim snapshots the approved car without losing the signed fare and route", async () => {
 reset();
 resetRateLimits();
 Object.assign(drivers[0],{vehicle:"Toyota Corolla White · CA123",plate:"CA123",vehicleMake:"Toyota",vehicleModel:"Corolla",vehicleYear:2020,vehicleColour:"White"});
 booking.aiAgentLog={productId:"go",testMode:true,totalCents:10000,route:{distanceKm:5}};
 assert.equal((await act("a","accept")).status,200);
 const meta=booking.aiAgentLog as Row;
 assert.equal(meta.totalCents,10000);
 assert.deepEqual(meta.route,{distanceKm:5});
 assert.deepEqual(meta.vehicleIdentity,{vehicle:"Toyota Corolla White · CA123",plate:"CA123",vehicleMake:"Toyota",vehicleModel:"Corolla",vehicleYear:2020,vehicleColour:"White",rideProduct:"go"});
 Object.assign(drivers[0],{vehicle:"Later car",plate:"LATER"});
 assert.equal((meta.vehicleIdentity as Row).plate,"CA123","a later profile edit cannot rewrite the accepted car");
});


test("expired offer cannot be accepted through a delayed notification even after every offer lapses",async()=>{
 reset();resetRateLimits();
 dispatchOffers=[{driverId:"a",status:"OFFERED",expiresAt:new Date(Date.now()-1),wave:1}];
 assert.equal((await act("a","accept")).status,409);
 assert.equal(booking.driverId,null);assert.equal(drivers[0].status,"ONLINE");
});

test("concurrent wrong handover guesses consume exactly five attempts before a correct guess",async()=>{
 reset();resetRateLimits();assert.equal((await act("a","accept")).status,200);
 const responses=await Promise.all(Array.from({length:8},()=>act("a","start","000000")));
 assert.equal(responses.filter(r=>r.status===400).length,5);
 assert.equal(responses.filter(r=>r.status===429).length,3);
 assert.equal(booking.otpAttempts,5);
 assert.equal((await act("a","start","123456")).status,429);
 assert.equal(booking.status,"ASSIGNED");
});

test("expired pickup code never starts a paid assignment",async()=>{
 reset();resetRateLimits();assert.equal((await act("a","accept")).status,200);
 booking.paidAt=new Date(Date.now()-1800001);booking.createdAt=booking.paidAt;
 assert.equal((await act("a","start","123456")).status,409);
 assert.equal(booking.status,"ASSIGNED");assert.equal(booking.pickupVerified,false);
});
