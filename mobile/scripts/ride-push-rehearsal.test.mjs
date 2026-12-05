import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertRidePushBuildMode, ridePushRehearsal, verifyRidePushExpoConfig } from "./ride-push-rehearsal.mjs";

const stage = new URL("https://nowww-private-rehearsal-fixture-om3gaholdings-projects.vercel.app/");
const testId = "bebd2ef5-2039-429b-8480-3c63f7f022fe";
const legacyId = "153effdb-7222-468e-a3cb-2d5c18ab2bbc";
const switches = { NOWWW_STAGING_EXPO_PROJECT_ID: testId, NOWWW_RIDE_PUSH_REHEARSAL: "1", NOWWW_STAGING_FIREBASE_PROJECT: "test-nowww-config" };
const c = (name) => ({client_info:{android_client_info:{package_name:name},mobilesdk_app_id:"1:123:android:abc01"},api_key:[{current_key:"AIza"+"a".repeat(35)}]});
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
  assert.equal(r.expoProjectId,testId);
  assert.equal(r.apiOrigin,stage.origin);
  assert.equal(r.supabaseOrigin,"https://zrjnxfwehbitqwzerwli.supabase.co");
  assert.deepEqual(JSON.parse(r.file.toString("utf8")),configured);
}));

test("missing, malformed and inherited Expo project IDs are refused", async () => {
  for (const projectId of [undefined, "not-a-project-id", legacyId, legacyId.toUpperCase()]) {
    await assert.rejects(ridePushRehearsal({...switches,NOWWW_STAGING_EXPO_PROJECT_ID:projectId},stage),/separate staging Expo project/);
  }
});
test("packaged config must pin the Expo project, private API, pilot package and disable updates", () => {
  const selected={expoProjectId:testId,apiOrigin:stage.origin};
  const config={extra:{eas:{projectId:testId},apiUrl:stage.origin},android:{package:"co.za.nowww.app.pilot"},updates:{enabled:false}};
  assert.doesNotThrow(()=>verifyRidePushExpoConfig(config,selected));
  for (const bad of [
    {...config,extra:{...config.extra,eas:{projectId:legacyId}}},
    {...config,extra:{...config.extra,apiUrl:"https://nowww.co.za"}},
    {...config,android:{package:"co.za.nowww.app"}},
    {...config,updates:{enabled:false,url:"https://u.expo.dev/"+legacyId}},
    {...config,updates:{enabled:true}},
    {...config,updates:{}},
  ]) assert.throws(()=>verifyRidePushExpoConfig(bad,selected),/isolated Expo binding/);
});

test("preview remains the default; staging or unknown arguments cannot downgrade it",()=>{
  assert.equal(assertRidePushBuildMode({},[]),false);
  assert.equal(assertRidePushBuildMode({NOWWW_RIDE_PUSH_REHEARSAL:"0"},[]),false);
  assert.equal(assertRidePushBuildMode(switches,[]),false);
  assert.equal(assertRidePushBuildMode(switches,["--staging-preflight"]),true);
  for (const env of [{NOWWW_STAGING_FIREBASE_PROJECT:"fixture"},{NOWWW_RIDE_PUSH_REHEARSAL:"true"},{}]) {
    assert.throws(()=>assertRidePushBuildMode(env,["--staging-preflight"]),/require/);
  }
  assert.throws(()=>assertRidePushBuildMode({NOWWW_STAGING_EXPO_PROJECT_ID:testId},[]),/require/);
  assert.throws(()=>assertRidePushBuildMode({},["--different"]),/Only/);
});
test("staging blocks incomplete Firebase client config before the SDK build",async()=>{
  const client=c("co.za.nowww.app.pilot");
  delete client.api_key;
  await using({...configured,client:[client]},e=>assert.rejects(ridePushRehearsal(e,stage),/Google API key/));
});
test("staging packaged config never includes a production HTTPS intent filter",()=>{
  const selected={expoProjectId:testId,apiOrigin:stage.origin};
  const config={extra:{eas:{projectId:testId},apiUrl:stage.origin},android:{package:"co.za.nowww.app.pilot",intentFilters:[]},updates:{enabled:false}};
  assert.doesNotThrow(()=>verifyRidePushExpoConfig(config,selected));
  config.android.intentFilters.push({action:"VIEW",data:[{host:"nowww.co.za"}]});
  assert.throws(()=>verifyRidePushExpoConfig(config,selected),/isolated Expo binding/);
});
