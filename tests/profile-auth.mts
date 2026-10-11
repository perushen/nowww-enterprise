import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{NODE_ENV:"test",ENTERPRISE_DEMO:"true"});delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const record={id:"owner",supabaseId:"subject",email:"owner@test.invalid",name:"Saved Name",phone:"+27820000000",role:"USER",address:{city:"Cape Town",pickup:{lat:-33,lng:18},profileCompletedAt:"2026-09-08"}};
let writes=0;
let lockEffect: (()=>void)|undefined;
let lockCount=0;
const users={findUnique:async({where}:{where:{id?:string;email?:string;supabaseId?:string}})=>where.id===record.id||where.email===record.email||where.supabaseId===record.supabaseId?{...record}:null,update:async({where,data}:{where:{id:string};data:object})=>{assert.equal(where.id,record.id);writes++;Object.assign(record,data);return {...record};},upsert:async({create}:{create:object})=>{writes++;return create;}};
const profileDb={user:users,$queryRaw:async(sql:TemplateStringsArray,...values:unknown[])=>{assert.match(sql.join("?"),/SELECT "id" FROM "User" WHERE "id" = .* FOR UPDATE/);assert.deepEqual(values,[record.id]);lockCount++;lockEffect?.();return [];}};
Object.assign(globalThis,{prisma:{...profileDb,$transaction:async(run:(tx:typeof profileDb)=>Promise<unknown>)=>run(profileDb)}});
const profile=await import("../app/api/profile/route");const {syncVerifiedUser}=await import("../lib/auth/profile");const {safeNext,profileComplete}=await import("../lib/auth/profile-validation");
const req=(body:unknown,actor="owner")=>new Request("https://nowww.invalid/api/profile",{method:"PATCH",headers:{"content-type":"application/json",...(actor?{"x-nowww-user-id":actor}:{})},body:JSON.stringify(body)});
test("profile rejects anonymous writes and protected account fields",async()=>{const before=writes;assert.equal((await profile.PATCH(req({},""))).status,401);assert.equal((await profile.PATCH(req({role:"ADMIN"}))).status,400);assert.equal(writes,before);});
test("profile validates contact details and preserves unrelated stored address data",async()=>{assert.equal((await profile.PATCH(req({name:"A",phone:"123",city:"X",marketing:true}))).status,400);const r=await profile.PATCH(req({name:"Updated Name",phone:"+27 82 111 1111",city:"Johannesburg",marketing:false}));assert.equal(r.status,200);assert.equal(record.phone,"+27821111111");assert.deepEqual(record.address.pickup,{lat:-33,lng:18});assert.equal(profileComplete(record),true);});
test("login preserves edited profile and cannot relink an email to another subject",async()=>{const before=writes;const auth={id:"subject",email:record.email,email_confirmed_at:"2026-09-08",user_metadata:{full_name:"Provider Name"}};const saved=await syncVerifiedUser(auth as never);assert.equal(saved.name,"Updated Name");assert.equal(writes,before);await assert.rejects(syncVerifiedUser({...auth,id:"attacker"} as never),/already has a profile/);});
test("new verified accounts never receive invented dialable phone numbers",async()=>{const fresh=await syncVerifiedUser({id:"new-subject",email:"new@test.invalid",email_confirmed_at:"2026-09-08",user_metadata:{}} as never);assert.equal(fresh.phone,"pending:new-subject");assert.equal(profileComplete(fresh),false);});
test("return targets reject external and backslash redirects while retaining requests",()=>{for(const value of ["https://evil.invalid","//evil.invalid","/\\evil.invalid","/\n/evil.invalid"])assert.equal(safeNext(value),"/");assert.equal(safeNext("/ride?resume=1"),"/ride?resume=1");});


test("account profile merges a fresh locked address and preserves customer memory",async()=>{
  const noahProfile={version:1,enabled:true,offersConsent:false,consentAt:"2026-10-11T00:00:00.000Z",updatedAt:"2026-10-11T00:00:00.000Z",answers:{household:4},skipped:[]};
  const before=lockCount;
  lockEffect=()=>{Object.assign(record.address,{noahProfile,onboarding:{declarations:{accepted:true}}});};
  try{
    const response=await profile.PATCH(req({name:"Updated Name",phone:"+27821111111",city:"Durban",marketing:false}));
    assert.equal(response.status,200);assert.equal(lockCount,before+1);
    assert.deepEqual((record.address as Record<string,unknown>).noahProfile,noahProfile);
    assert.deepEqual((record.address as Record<string,unknown>).onboarding,{declarations:{accepted:true}});
    assert.deepEqual(record.address.pickup,{lat:-33,lng:18});
  }finally{lockEffect=undefined;}
});

test("account profile cannot resurrect memory deleted before acquiring its row lock",async()=>{
  lockEffect=()=>{delete (record.address as Record<string,unknown>).noahProfile;};
  try{
    const response=await profile.PATCH(req({name:"Updated Name",phone:"+27821111111",city:"Durban",marketing:false}));
    assert.equal(response.status,200);assert.equal(Object.hasOwn(record.address,"noahProfile"),false);
  }finally{lockEffect=undefined;}
});
