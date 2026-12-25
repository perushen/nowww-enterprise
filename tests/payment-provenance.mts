import assert from "node:assert/strict";
import test from "node:test";
import { classifyStoredPayment,canonicalPaystackReference,MAX_PROVENANCE_EVENTS } from "../lib/payment-provenance";
import { syntheticLivePayment } from "./support/verified-live-payment";
Object.assign(process.env,{NODE_ENV:"test",VERCEL_ENV:"production",ADMIN_REQUIRE_AUTH:"true",NEXT_PUBLIC_SUPABASE_URL:"https://project.supabase.invalid",NEXT_PUBLIC_SUPABASE_ANON_KEY:"synthetic"});
const live=syntheticLivePayment("booking-A",10000);
const reference=canonicalPaystackReference("booking-B","live");
const paystack={...syntheticLivePayment("booking-B",10000),paymentProvider:"paystack",stripeSessionId:null,stripePaymentIntentId:null,
 aiAgentLog:{payment:{receiptMode:"live",provider:"paystack"}},paystackAttempt:{bookingId:"booking-B",mode:"live",reference,transactionId:"12345",amountCents:10000,currency:"ZAR",status:"PAID"},
 paymentEvents:[{provider:"paystack",providerEventId:"paystack:charge:"+reference,type:"charge.success",bookingId:"booking-B",amountCents:10000,currency:"zar",status:"PROCESSED",paymentIntentId:"12345",sessionId:null}]};
test("exact live Stripe and Paystack settlement evidence is identified, never current config",()=>{
 assert.equal(classifyStoredPayment(live).kind,"LIVE_VERIFIED");assert.equal(classifyStoredPayment(paystack).kind,"LIVE_VERIFIED");
 const legacy={...live,aiAgentLog:null};assert.equal(classifyStoredPayment(legacy).kind,"LIVE_VERIFIED");
 assert.equal(classifyStoredPayment({...live,aiAgentLog:{payment:{receiptMode:"live",provider:"stripe"}},paymentEvents:[]}).kind,"UNKNOWN");
 for(const row of [{...live,stripeSessionId:"session"},{...live,totalCents:null},{...live,total:100.001},{...live,creditAppliedCents:-1},{...live,paymentStatus:"PENDING"},{...paystack,paystackAttempt:{...paystack.paystackAttempt,transactionId:null}}])assert.equal(classifyStoredPayment(row).kind,"UNKNOWN");
});
test("mismatched reference, event, currency, mode, amount, held events or incomplete reads cannot clear",()=>{
 for(const patch of [{sessionId:"cs_live_other"},{paymentIntentId:"pi_other"},{amountCents:9999},{currency:"usd"},{bookingId:"foreign"},{provider:"paystack"},{providerEventId:"fake"}]){
   assert.equal(classifyStoredPayment({...live,paymentEvents:[{...live.paymentEvents[0],...patch}]}).kind,"CONFLICT");
 }
 assert.equal(classifyStoredPayment({...live,aiAgentLog:{testMode:true}}).kind,"CONFLICT");
 assert.equal(classifyStoredPayment({...paystack,paystackAttempt:{...paystack.paystackAttempt,mode:"test"}}).kind,"CONFLICT");
 assert.equal(classifyStoredPayment({...paystack,paymentEvents:[{...paystack.paymentEvents[0],providerEventId:"paystack:charge:wrong"}]}).kind,"CONFLICT");
 assert.equal(classifyStoredPayment({...live,paymentEvents:[...live.paymentEvents,{type:"settlement.snapshot_review",status:"IGNORED"}]}).kind,"HELD");
 assert.equal(classifyStoredPayment({...live,paymentEvents:[...live.paymentEvents,{type:"refund.mismatch",status:"NEEDS_REVIEW"}]}).kind,"HELD");
 assert.equal(classifyStoredPayment({...live,paymentEvents:Array(MAX_PROVENANCE_EVENTS+1).fill(live.paymentEvents[0])}).kind,"UNKNOWN");
 assert.equal(classifyStoredPayment({...live,paymentEvents:null}).kind,"UNKNOWN");
 assert.equal(classifyStoredPayment({id:"test",paymentStatus:"TEST_PAID"}).kind,"SANDBOX");
});

type Row=Record<string,unknown>;
let data:Row[]=[];let reads=0;let single:unknown=live;const calls:Row[]=[];
Object.assign(globalThis,{supabaseAuth:{fromToken:async(token:string)=>({id:token==="header.admin.signature"?"admin":"customer",email:"synthetic@example.invalid",emailConfirmed:true})},
 prisma:{user:{findFirst:async({where}:{where:{supabaseId:string}})=>({id:where.supabaseId,supabaseId:where.supabaseId,email:"synthetic@example.invalid",name:"Synthetic",phone:"",role:where.supabaseId==="admin"?"ADMIN":"USER"})},
 booking:{findUnique:async()=>{reads++;return structuredClone(single)},findMany:async(q:Row)=>{reads++;calls.push(q);return structuredClone(data)}}}});
const {operationalPaymentGuard}=await import("../lib/payment-provenance-server");
const {GET}=await import("../app/api/admin/payment-provenance/route");
const request=(role:string,query="")=>new Request("https://nowww.invalid/api/admin/payment-provenance"+query,{headers:{authorization:`Bearer header.${role}.signature`,"x-nowww-auth-mode":"bearer"}});
test("production operational CAS uses exact processed charge and refuses missing or stale provenance",async()=>{
 single=live;const guard=await operationalPaymentGuard(live);
 assert.equal(guard?.paymentStatus,"PAID");assert.equal(guard?.paymentProvider,"stripe");assert.equal(guard?.stripeSessionId,live.stripeSessionId);
 assert.match(JSON.stringify(guard?.paymentEvents),/PROCESSED/);assert.match(JSON.stringify(guard?.paymentEvents),/NEEDS_REVIEW/);
 single={...live,paymentEvents:[]};assert.equal(await operationalPaymentGuard(live),null);
 single={...live,totalCents:1};assert.equal(await operationalPaymentGuard(live),null);
 single=paystack;const ps=await operationalPaymentGuard(paystack);assert.match(JSON.stringify(ps?.paystackAttempt),/"mode":"live"/);
 assert.equal(await operationalPaymentGuard({...live,paymentStatus:"TEST_PAID"}),null);
});
test("operator inventory is bounded and redacted, with no writes or provider requests",async()=>{
 const count=reads;assert.equal((await GET(request("customer"))).status,403);assert.equal(reads,count);
 assert.equal((await GET(request("admin","?after=x&after=y"))).status,400);
 data=[{...live,createdAt:new Date(),ledgerEntries:[{account:"MERCHANT",amountCents:-5000,currency:"zar"},{account:"CUSTOMER",amountCents:10000,currency:"zar"},{account:"PLATFORM",amountCents:-5000,currency:"zar"}],user:{email:"secret@example.invalid"}},
   {...paystack,createdAt:new Date(),ledgerEntries:[{account:"DRIVER",amountCents:-200,currency:"zar"}],paymentEvents:[]}];
 const res=await GET(request("admin"));assert.equal(res.status,200);assert.match(res.headers.get("cache-control")||"",/private, no-store/);
 const body=await res.json();assert.equal(body.readOnly,true);assert.equal(body.pageCounts.LIVE_VERIFIED,1);assert.equal(body.pageCounts.UNKNOWN,1);
 assert.equal(body.inventory[0].ledger.merchantCents,-5000);assert.equal(body.inventory[1].requiresReview,true);
 assert.doesNotMatch(JSON.stringify(body),/secret@example|cs_live_|pi_booking|12345|nowww-live-/);
 assert.equal(calls.at(-1)?.take,51);
 data=Array.from({length:51},(_,i)=>({...live,id:"next-"+String(i).padStart(3,"0"),paymentEvents:[],createdAt:new Date(),ledgerEntries:[]}));
 const page=await(await GET(request("admin","?after=next-"))).json();
 assert.equal(page.inventory.length,50);assert.equal(page.hasMore,true);assert.equal(page.nextCursor,"next-049");
 data=[{...live,id:"foreign-before",ledgerEntries:[]}];assert.equal((await GET(request("admin","?after=z"))).status,503);
});

test("owner projection of historical PAID never shows unverified money as cleared",async()=>{
 const { customerPaymentReviews }=await import("../lib/customer-payment-review");
 const global=globalThis as unknown as {prisma:{booking:{findMany:(q:Row)=>Promise<Row[]>};paymentEvent?:unknown}};
 const original=global.prisma.booking.findMany;
 Object.assign(global.prisma,{paymentEvent:{findMany:async()=>[]}});
 try {
  global.prisma.booking.findMany=async(q:Row)=>{
   const where=q.where as {userId:string;id:{in:string[]}};
   assert.equal(where.userId,"customer");assert.deepEqual(where.id.in,[live.id]);
   return [{...live,userId:"customer",paymentEvents:[]}];
  };
  const review=await customerPaymentReviews("customer",[live.id],[{id:live.id,paymentStatus:"PAID"}]);
  assert.equal(review.get(live.id),"HELD");
  global.prisma.booking.findMany=async()=>[{...live,userId:"foreign"}];
  await assert.rejects(customerPaymentReviews("customer",[live.id],[{id:live.id,paymentStatus:"PAID"}]),/Could not verify/);
  global.prisma.booking.findMany=async()=>[{...live,userId:"customer"}];
  assert.equal((await customerPaymentReviews("customer",[live.id],[{id:live.id,paymentStatus:"PAID"}])).get(live.id),"CLEAR");
 }finally{global.prisma.booking.findMany=original;}
});

 test("historical refund without exact full refund evidence remains under operator and customer review",async()=>{
  const row={...live,paymentStatus:"REFUNDED",createdAt:new Date(),ledgerEntries:[]};
  data=[row];const uncertain=await(await GET(request("admin"))).json();
  assert.equal(uncertain.inventory[0].provenance,"LIVE_VERIFIED");assert.equal(uncertain.inventory[0].refundProvenance,"REVIEW_REQUIRED");assert.equal(uncertain.inventory[0].requiresReview,true);
  const full={bookingId:live.id,provider:"stripe",providerEventId:"evt_verified_refund",type:"charge.refunded",status:"PROCESSED",amountCents:live.totalCents,paymentIntentId:live.stripePaymentIntentId,currency:"zar",detail:"Verified full live refund."};
  data=[{...row,paymentEvents:[...live.paymentEvents,full]}];const verified=await(await GET(request("admin"))).json();
  assert.equal(verified.inventory[0].refundProvenance,"VERIFIED_FULL_LIVE");assert.equal(verified.inventory[0].requiresReview,false);
  const {customerPaymentReviews}=await import("../lib/customer-payment-review");
  const global=globalThis as unknown as {prisma:{booking:{findMany:(q:Row)=>Promise<Row[]>};paymentEvent?:unknown}};
  const original=global.prisma.booking.findMany;Object.assign(global.prisma,{paymentEvent:{findMany:async()=>[]}});
  try{
   global.prisma.booking.findMany=async()=>[{...row,userId:"customer"}];
   assert.equal((await customerPaymentReviews("customer",[live.id],[{id:live.id,paymentStatus:"REFUNDED"}])).get(live.id),"REFUND_REVIEW");
   global.prisma.booking.findMany=async()=>[{...data[0],userId:"customer"}];
   assert.equal((await customerPaymentReviews("customer",[live.id],[{id:live.id,paymentStatus:"REFUNDED"}])).get(live.id),"CLEAR");
  }finally{global.prisma.booking.findMany=original;}
 });
 test("a pending refund blocks an otherwise verified operational charge",async()=>{
  single={...live,paymentEvents:[...live.paymentEvents,{bookingId:live.id,type:"charge.refunded",status:"RECEIVED"}]};
  assert.equal(await operationalPaymentGuard(live),null);
  single=live;const guard=await operationalPaymentGuard(live);assert.match(JSON.stringify(guard?.paymentEvents),/charge.refunded/);
 });

test("credited historical charge needs exact atomic debit marker, gross and owner; zero-credit history is unchanged",()=>{
 const credited={...live,userId:"owner",creditAppliedCents:2000,paymentEvents:[{...live.paymentEvents[0],amountCents:8000}]};
 assert.equal(classifyStoredPayment(credited).reason,"REWARD_COMMIT_UNVERIFIED");
 const committed={...credited,aiAgentLog:{...live.aiAgentLog,rewardSettlement:{version:"reward-settlement-v1",
  bookingId:credited.id,ownerId:"owner",grossCents:10000,appliedCents:2000,chargedCents:8000,currency:"zar",mode:"live",provider:"stripe",
  reference:live.stripeSessionId,paymentIntentId:live.stripePaymentIntentId,
  debits:[{id:"debit",lotId:"lot",reference:"credit-debit",amountCents:-2000}]}}};
 assert.equal(classifyStoredPayment(committed).kind,"LIVE_VERIFIED");
 for(const patch of [{ownerId:"foreign"},{appliedCents:1000},{chargedCents:9000},{reference:"foreign"},{debits:[]},
  {debits:[{id:"debit",lotId:"lot",reference:"credit-debit",amountCents:-1000},{id:"debit",lotId:"lot2",reference:"second",amountCents:-1000}]}]){
   assert.equal(classifyStoredPayment({...committed,aiAgentLog:{...committed.aiAgentLog,rewardSettlement:{...committed.aiAgentLog.rewardSettlement,...patch}}}).kind,"HELD");
 }
});
