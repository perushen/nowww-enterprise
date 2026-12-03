import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
const root='/workspace/nowww-noah-concierge';
const { assertIntegrationDatabaseTarget }=await import(`${root}/tests/helpers/database-target.ts`);
const target=assertIntegrationDatabaseTarget();
assert.equal(target.pathname,'/nowww_web_20261031');
Object.assign(process.env,{NODE_ENV:'test',ENTERPRISE_DEMO:'true',ADMIN_REQUIRE_AUTH:'true',PAYMENT_PROVIDER:'stripe',STRIPE_SECRET_KEY:'sk_test_synthetic_independent_expiry_no_provider',NOAH_QUOTE_SECRET:'synthetic-independent-transport-expiry-key',NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED:'false'});
for(const key of ['VERCEL_ENV','NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'])delete process.env[key];
const db=new PrismaClient({adapter:new PrismaPg({connectionString:target.toString()})});
const globals=globalThis as unknown as {prisma?:PrismaClient};const previous=globals.prisma;globals.prisma=db;
const pool=new Pool({connectionString:target.toString()});const lock=await pool.connect();
const tag=randomUUID(),owner=`independent-expiry-${tag}`,driver=`independent-expiry-driver-${tag}`,quoteId=randomUUID(),id=`trip_${quoteId}`;
const sourceFiles=['lib/transport.ts','lib/agent-commerce.ts','app/api/transport/confirm/route.ts'];
const source=Object.fromEntries(sourceFiles.map(path=>[path,createHash('sha256').update(readFileSync(`${root}/${path}`)).digest('hex')]));
let held=false;
try{
 await db.user.createMany({data:[{id:owner,name:'Synthetic expiry fixture',email:`${owner}@example.invalid`,phone:owner},{id:driver,name:'Synthetic driver fixture',email:`${driver}@example.invalid`,phone:driver,role:'DRIVER'}]});
 await db.driver.create({data:{userId:driver,vehicle:'Synthetic QA vehicle',rideProduct:'go',approvalStatus:'APPROVED',status:'ONLINE',currentLat:1.01,currentLng:1.01,locationAccuracy:5,locationUpdatedAt:new Date()}});
 const {signTransport}=await import(`${root}/lib/transport.ts`);
 const route=await import(`${root}/app/api/transport/confirm/route.ts`);
 const quote={kind:'transport' as const,id:quoteId,userId:owner,expiresAt:Date.now()+1800,service:'RIDE' as const,productId:'go',pickup:{address:'Synthetic pickup',lat:1.01,lng:1.01},dropoff:{address:'Synthetic destination',lat:1.02,lng:1.02},route:{distanceKm:2,durationMin:4,geometry:{type:'LineString' as const,coordinates:[[1.01,1.01],[1.02,1.02]] as [number,number][]}},totalCents:5000,testMode:true,availableDrivers:1};
 const token=signTransport(quote);const request=()=>new Request('http://127.0.0.1/api/transport/confirm',{method:'POST',headers:{'content-type':'application/json','x-nowww-user-id':owner},body:JSON.stringify({token,confirmed:true})});
 await lock.query('BEGIN');held=true;await lock.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id]);
 const first=route.POST(request(),undefined);
 let waiting=false;const deadline=Date.now()+1200;
 while(Date.now()<deadline){const rows=await db.$queryRaw<Array<{waiting:number}>>`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%pg_advisory_xact_lock%'`;if(rows[0].waiting>0){waiting=true;break;}await delay(10);}
 assert.equal(waiting,true,'First real handler must wait on held PostgreSQL lock before quote expiry');
 await delay(Math.max(0,quote.expiresAt-Date.now()+20));
 const second=await route.POST(request(),undefined),secondBody=await second.json();
 assert.equal(second.status,409);assert.equal(secondBody.code,'confirmation_rejected');assert.match(secondBody.error,/expired/i);
 assert.equal(await db.booking.count({where:{id}}),0);
 await lock.query('COMMIT');held=false;
 const committed=await first,firstBody=await committed.json();assert.equal(committed.status,200,JSON.stringify(firstBody));assert.equal(firstBody.bookingId,id);
 assert.equal(await db.booking.count({where:{id,userId:owner}}),1);
 const result={executedAtUtc:new Date().toISOString(),scope:'Real PostgreSQL and actual confirmation handlers on isolated loopback DB; no provider calls, hosted requests or browser execution',targetDatabase:'nowww_web_20261031',sourceSha256:source,firstRequestObservedWaitingOnRealAdvisoryLock:true,repeatedExpiredRequest:{status:second.status,code:secondBody.code,error:secondBody.error},firstRequestAfterRelease:{status:committed.status,bookingCreated:true},finding:'confirmation_rejected establishes rejection of this invocation, not absence of an earlier same-quote commitment',result:'REPRODUCED'};
 writeFileSync(`${root}/docs/evidence/continuation-2026-10-25/next-increment/transport-expiry-race-reproduced.json`,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{
 if(held)await lock.query('ROLLBACK');lock.release();await pool.end();
 await db.booking.deleteMany({where:{id,userId:owner}});await db.driver.deleteMany({where:{userId:driver}});await db.rateLimitCounter.deleteMany({where:{key:{contains:owner}}});await db.user.deleteMany({where:{id:{in:[owner,driver]}}});globals.prisma=previous;await db.$disconnect();
}
