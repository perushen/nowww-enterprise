import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true",ADMIN_REQUIRE_AUTH:"true"});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;delete process.env.VERCEL_ENV;
type Row = Record<string,unknown>;
const user=(id:string,role="USER")=>({id,email:id+"@example.invalid",name:id,phone:"",role,supabaseId:null});
const users=[user("customer"),user("foreign"),user("admin","ADMIN"),user("driverUser","DRIVER")];
const base={id:"order",userId:"customer",type:"GROCERY",status:"ARRIVED",paymentStatus:"PAID",total:100,totalCents:10000,createdAt:new Date("2026-12-24T00:00:00Z"),fulfillment:"collection",merchantStatus:"READY",vendorId:"vendor",driverId:null,dispatchReady:false,aiAgentLog:{source:"noah-commerce",vendorId:"vendor",fulfillment:"collection"},otpCode:"111111",pickupCode:"222222",stripeSessionId:"secret",vendor:{businessName:"Synthetic"},driver:null,user:users[0],orderLines:[]};
let row:Row, reads:number;
let leakForeign=false,reviewReadFailure=false;let reviewRows:Row[]=[];let reviewReads:Row[]=[];
function reset(){row=structuredClone(base);reads=0;leakForeign=false;reviewReadFailure=false;reviewRows=[];reviewReads=[];}
reset();
Object.assign(globalThis,{prisma:{
 user:{findUnique:async({where}:{where:Row})=>users.find(u=>u.id===where.id)||null},
 paymentEvent:{findMany:async({where}:{where:Row})=>{reviewReads.push(where);if(reviewReadFailure)throw Error("private database host");return structuredClone(reviewRows)}},
 booking:{
  findMany:async({where,take}:{where:Row;take:number})=>{reads++;if(!Number.isInteger(take))throw Error("invalid take");return (!where.userId || where.userId===row.userId || leakForeign)?[structuredClone(row)]:[];},
  findUnique:async({where}:{where:Row})=>{reads++;return where.id===row.id?structuredClone(row):null}
 }
}});
const list=await import("../app/api/bookings/route");
const detail=await import("../app/api/bookings/[id]/route");
const req=(path:string,actor?:string)=>new Request("https://nowww.invalid"+path,{headers:actor?{"x-nowww-user-id":actor}:{}});
const ctx={params:Promise.resolve({id:"order"})};
test("private collection list and detail echo a verified self scope and owner, no caches",async()=>{
 reset();
 const l=await list.GET(req("/api/bookings?take=40","customer"));
 const d=await detail.GET(req("/api/bookings/order?scope=self","customer"),ctx);
 for(const r of [l,d]){assert.equal(r.status,200);assert.match(r.headers.get("cache-control")||"",/private.*no-store/);assert.equal((await r.clone().json()).ownerId,"customer");assert.equal((await r.clone().json()).scope,"self")}
 const lb=(await l.json()).bookings[0], db=(await d.json()).booking;
 assert.equal(lb.canConfirmCollection,true);assert.equal(db.canConfirmCollection,true);assert.equal(lb.paymentReview,"CLEAR");assert.equal(db.paymentReview,"CLEAR");
 assert.equal(lb.otpCode,null);assert.equal(lb.pickupCode,undefined);assert.equal(db.otpCode,undefined);assert.equal(db.pickupCode,undefined);assert.equal(db.stripeSessionId,undefined);
});
test("collection permission must change in both actual reads for inconsistent state",async()=>{
 for(const mismatch of [{paymentStatus:"REFUNDED"},{merchantStatus:"PREPARING"},{fulfillment:"delivery"},{dispatchReady:true},{driverId:"driver"},{vendorId:"other"},{status:"COMPLETED"}]){
  reset();Object.assign(row,mismatch);
  const l=await list.GET(req("/api/bookings?take=40","customer"));const d=await detail.GET(req("/api/bookings/order?scope=self","customer"),ctx);
  assert.equal((await l.json()).bookings[0].canConfirmCollection,false);assert.equal((await d.json()).booking.canConfirmCollection,false);
 }
});
test("explicit customer scope denies even an operator or assigned driver reading another customer's booking",async()=>{
 reset();row.driver={id:"driver",userId:"driverUser",vehicle:"CAR",user:users[3]};row.driverId="driver";
 for(const actor of ["foreign","admin","driverUser"]){const r=await detail.GET(req("/api/bookings/order?scope=self",actor),ctx);assert.equal(r.status,404,actor);assert.match(r.headers.get("cache-control")||"",/no-store/)}
 const a=await detail.GET(req("/api/bookings/order","admin"),ctx);assert.equal(a.status,200);assert.equal((await a.json()).scope,"admin");
 const d=await detail.GET(req("/api/bookings/order","driverUser"),ctx);assert.equal(d.status,200);assert.equal((await d.json()).scope,"driver");
});
test("anonymous reads stay anonymous and private, not a fabricated self list",async()=>{
 reset();const l=await list.GET(req("/api/bookings"));assert.deepEqual(await l.json(),{bookings:[],scope:"anonymous"});assert.match(l.headers.get("cache-control")||"",/no-store/);
 const d=await detail.GET(req("/api/bookings/order?scope=self"),ctx);assert.equal(d.status,401);assert.match(d.headers.get("cache-control")||"",/no-store/);
});
test("reject ambiguous query before database read",async()=>{
 reset();
 for(const path of ["/api/bookings?take=abc","/api/bookings?take=1.5","/api/bookings?take=0","/api/bookings?take=101","/api/bookings?take=1&take=2","/api/bookings?scope=self&scope=admin","/api/bookings?take="]){assert.equal((await list.GET(req(path,"customer"))).status,400,path)}
 for(const path of ["/api/bookings/order?scope=admin","/api/bookings/order?scope=self&scope=self"]){assert.equal((await detail.GET(req(path,"customer"),ctx)).status,400,path)}
 assert.equal(reads,0);
});
test("an incorrectly scoped data result is not serialized to the customer",async()=>{
 reset();leakForeign=true;const l=await list.GET(req("/api/bookings","foreign"));assert.equal(l.status,503);assert.equal((await l.json()).bookings,undefined);
});

test("actual authenticated self reads echo only the bearer subject and local owner",async()=>{
 reset();
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:"https://project.supabase.invalid",NEXT_PUBLIC_SUPABASE_ANON_KEY:"synthetic"});
 const account={...users[0],supabaseId:"sb-customer"};
 const {prisma}=globalThis as any;
 prisma.user.findFirst=async({where}:any)=>where.supabaseId==="sb-customer"?account:null;
 Object.assign(globalThis,{supabaseAuth:{fromCookies:async()=>{throw Error("Private bearer must not consult cookies")},fromToken:async()=>({id:"sb-customer",email:"synthetic@example.invalid",emailConfirmed:true})}});
 const bearer=(path:string)=>new Request("https://nowww.invalid"+path,{headers:{authorization:"Bearer header.payload.signature","x-nowww-auth-mode":"bearer"}});
 try {
  for(const response of [await list.GET(bearer("/api/bookings?take=40")),await detail.GET(bearer("/api/bookings/order?scope=self"),ctx)]){
   assert.equal(response.status,200);
   assert.match(response.headers.get("cache-control")||"",/no-store/);
   const payload=await response.json();assert.equal(payload.ownerId,"customer");assert.equal(payload.authSubject,"sb-customer");
  }
 } finally {delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;delete (globalThis as any).supabaseAuth;}
});

test("only own list and detail project a safe payment review state, never provider evidence",async()=>{
 reset();reviewRows=[{bookingId:"order",type:"settlement.snapshot_review",detail:"private charge",providerEventId:"secret",amountCents:9000,status:"IGNORED"}];
 for(const response of [await list.GET(req("/api/bookings?take=40","customer")),await detail.GET(req("/api/bookings/order?scope=self","customer"),ctx)]){
  assert.equal(response.status,200);const data=await response.json();const b=data.booking??data.bookings[0];assert.equal(b.paymentReview,"HELD");assert.equal(b.canConfirmCollection,false);assert.equal(b.otpCode??null,null);assert.equal(b.pickupCode??null,null);
  assert.doesNotMatch(JSON.stringify(data),/private charge|providerEventId|settlement.snapshot_review/);
 }
 assert.equal(reviewReads.length,2);assert.ok(reviewReads.every(w=>JSON.stringify(w).includes("customer")&&JSON.stringify(w).includes("order")));
 reviewRows.push({bookingId:"order",type:"settlement.snapshot_refund_review"});
 const d=await detail.GET(req("/api/bookings/order?scope=self","customer"),ctx);assert.equal((await d.json()).booking.paymentReview,"REFUND_REVIEW");
});
test("unknown or foreign payment review reads cannot be treated as clear",async()=>{
 reset();reviewReadFailure=true;
 for(const response of [await list.GET(req("/api/bookings","customer")),await detail.GET(req("/api/bookings/order?scope=self","customer"),ctx)]){assert.equal(response.status,503);assert.doesNotMatch(JSON.stringify(await response.json()),/private database host/)}
 reset();reviewRows=[{bookingId:"foreign-order",type:"settlement.snapshot_review"}];assert.equal((await list.GET(req("/api/bookings","customer"))).status,503);
 reset();row.driver={id:"driver",userId:"driverUser",vehicle:"CAR",user:users[3]};row.driverId="driver";for(const actor of ["foreign","driverUser","admin"]){const response=await detail.GET(req("/api/bookings/order?scope=self",actor),ctx);assert.equal(response.status,404)}
 assert.equal(reviewReads.length,0);
});
