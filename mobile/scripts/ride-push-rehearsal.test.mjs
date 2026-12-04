import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ridePushRehearsal } from "./ride-push-rehearsal.mjs";

const stage = new URL("https://nowww-private-rehearsal-fixture-om3gaholdings-projects.vercel.app/");
const switches = { NOWWW_RIDE_PUSH_REHEARSAL: "1", NOWWW_STAGING_FIREBASE_PROJECT: "test-nowww-config" };
const c = (name) => ({client_info:{android_client_info:{package_name:name},mobilesdk_app_id:"1:123:android:abc01"}});
const configured = {project_info:{project_id:"test-nowww-config",project_number:"123"},client:[c("co.za.nowww.app.pilot")]};
const using = async (data, f) => {
  const dir = await mkdtemp(join(tmpdir(),"nowww-push-check-"));
  try {
    const name = join(dir,"test.json");
    await writeFile(name,JSON.stringify(data),{mode:0o600});
    return await f({...switches,NOWWW_STAGING_FIREBASE_CONFIG:name});
  } finally {await rm(dir,{recursive:true,force:true});}
};
test("default build has no Firebase binding",async()=>assert.equal(await ridePushRehearsal({},new URL("https://nowww.co.za")),null));
test("production, lookalike, and URL credentials are rejected",async()=>{
  for (const url of ["https://nowww.co.za","https://evil.example","https://a@"+stage.hostname,"https://"+stage.hostname+":444","https://"+stage.hostname+"/api"])
    await assert.rejects(ridePushRehearsal(switches,new URL(url)),/designated private staging/);
});
test("missing Firebase config does not degrade to a no-push build",async()=>assert.rejects(ridePushRehearsal(switches,stage),/Supply/));
test("wrong Firebase project is rejected",async()=>using({...configured,project_info:{project_id:"wrong-project",project_number:"123"}},e=>assert.rejects(ridePushRehearsal(e,stage),/project mismatch/)));
test("production Android package is rejected",async()=>using({...configured,client:[c("co.za.nowww.app")]},e=>assert.rejects(ridePushRehearsal(e,stage),/pilot package/)));
test("duplicate package and mismatched sender are rejected",async()=>{
  for(const clients of [[c("co.za.nowww.app.pilot"),c("co.za.nowww.app.pilot")],[{client_info:{android_client_info:{package_name:"co.za.nowww.app.pilot"},mobilesdk_app_id:"1:456:android:abc01"}}]])
    await using({...configured,client:clients},e=>assert.rejects(ridePushRehearsal(e,stage),/pilot package/));
});
test("correct pilot config binds exclusively to staging auth",async()=>using(configured,async e=>{
  const r=await ridePushRehearsal(e,stage);
  assert.equal(r.supabaseOrigin,"https://zrjnxfwehbitqwzerwli.supabase.co");
  assert.deepEqual(JSON.parse(r.file.toString("utf8")),configured);
}));
