import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{NODE_ENV:"test",ADMIN_REQUIRE_AUTH:"true",NEXT_PUBLIC_SUPABASE_URL:"https://project.supabase.invalid",NEXT_PUBLIC_SUPABASE_ANON_KEY:"synthetic"});
let writes=0;let cookieReads=0;let event={id:"review",detail:"Provider receipt held",type:"settlement.snapshot_review",status:"NEEDS_REVIEW"};
Object.assign(globalThis,{supabaseAuth:{fromCookies:async()=>{cookieReads++;return {id:"operator",email:"operator@example.invalid",emailConfirmed:true}},fromToken:async(token:string)=>token==="header.operator.signature"?{id:"operator",email:"operator@example.invalid",emailConfirmed:true}:token==="header.member.signature"?{id:"member",email:"member@example.invalid",emailConfirmed:true}:null},prisma:{user:{findFirst:async({where}:{where:{supabaseId:string}})=>({id:where.supabaseId,supabaseId:where.supabaseId,email:where.supabaseId+"@example.invalid",name:"Synthetic",phone:"",role:where.supabaseId==="operator"?"ADMIN":"USER"})},paymentEvent:{findUnique:async()=>event,update:async({data}:{data:Partial<typeof event>})=>{writes++;event={...event,...data};return event}}}});
const {POST}=await import("../app/api/admin/payments/route");
const req=(action:string,operator=true)=>new Request("https://nowww.invalid/api/admin/payments",{method:"POST",headers:{"content-type":"application/json","x-nowww-auth-mode":"bearer",authorization:"Bearer header."+(operator?"operator":"member")+".signature"},body:JSON.stringify({id:"review",action,note:"Operator reviewed receipt"})});
test("operator note cannot dismiss or resolve a held settlement or refund observation",async()=>{
 for(const type of ["settlement.snapshot_review","settlement.snapshot_refund_review","charge.success","checkout.session.completed","refund.unconfirmed","charge.refunded"]){event.type=type;for(const action of ["dismiss","resolve"])assert.equal((await POST(req(action))).status,409)}
 assert.equal(writes,0);assert.equal(event.status,"NEEDS_REVIEW");
});
test("ordinary exception resolution remains available to an authorized operator",async()=>{
 event.type="ordinary";assert.equal((await POST(req("resolve",false))).status,403);assert.equal(writes,0);
 assert.equal((await POST(req("resolve"))).status,200);assert.equal(writes,1);assert.equal(event.status,"PROCESSED");
});

test("invalid explicit bearer cannot fall through to an ambient admin or open demo",async()=>{
 const invalid=req("resolve");
 invalid.headers.set("authorization","Bearer header.invalid.signature");
 assert.equal((await POST(invalid)).status,401);
 assert.equal(writes,1);assert.equal(cookieReads,0);
 // Explicit auth mode remains mandatory even when development public admin is enabled.
 delete process.env.NEXT_PUBLIC_SUPABASE_URL;
 delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 delete process.env.ADMIN_REQUIRE_AUTH;
 process.env.ENTERPRISE_DEMO="true";
 assert.equal((await POST(req("resolve"))).status,401);
 assert.equal(writes,1);assert.equal(cookieReads,0);
});
