import assert from "node:assert/strict";
import test from "node:test";

// Isolated adapter intentionally returns only a 20-row page while aggregates
// represent the full cohort. A recent page must never set weekly totals.
Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true"});
for(const key of ["VERCEL_ENV","NEXT_PUBLIC_SUPABASE_URL","NEXT_PUBLIC_SUPABASE_ANON_KEY"])delete process.env[key];
const scopes:Array<Record<string,unknown>>=[];
let pageTake:unknown;
Object.assign(globalThis,{prisma:{
 user:{findUnique:async()=>({id:"cohort-general",email:"cohort@example.invalid",name:"Synthetic General",phone:"synthetic",role:"DRIVER"})},
 driver:{findUnique:async()=>({id:"cohort-driver"})},
 booking:{findMany:async({take}:{take:number})=>{pageTake=take;return [];},count:async({where}:{where:Record<string,unknown>})=>{scopes.push(where);return 101;}},
 ledgerEntry:{findMany:async()=>[],aggregate:async({where}:{where:{booking:Record<string,unknown>;driverId?:string;reference?:unknown}})=>{scopes.push(where.booking);return {_sum:{amountCents:where.driverId?-80800:101000}};}},
}});
const route=await import("../app/api/drivers/earnings/route");
test("earnings aggregate entire completion cohorts independently of paged history",async()=>{
 const response=await route.GET(new Request("http://localhost/api/drivers/earnings",{headers:{"x-nowww-user-id":"cohort-general"}}));
 assert.equal(response.status,200);
 const body=await response.json();
 assert.equal(pageTake,20);assert.deepEqual(body.recent,[]);
 assert.deepEqual(body.earnings.week,{trips:101,gross:1010,net:808});
 assert.equal(body.earnings.source,"ledger");
 assert.equal(Date.parse(body.earnings.weekWindow.to)-Date.parse(body.earnings.weekWindow.from),7*86400000);
 assert.equal(scopes.length,9);
 for(const where of scopes){assert.equal(where.driverId,"cohort-driver");assert.equal(where.status,"COMPLETED");assert.equal(where.paymentStatus,"PAID");assert.equal("take" in where,false);const time=where.lifecycleUpdatedAt as {gte:Date;lte:Date};assert.ok(time.gte instanceof Date);assert.ok(time.lte instanceof Date);assert.ok(time.gte<=time.lte);}
});
