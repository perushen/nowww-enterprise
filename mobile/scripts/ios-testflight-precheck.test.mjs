import assert from "node:assert/strict";
import test from "node:test";
import {inspectIosTestFlight} from "./ios-testflight-precheck.mjs";
const expected={bundleId:"co.za.nowww.app.qa",resolvedBundle:"co.za.nowww.app.qa",apiOrigin:"https://qa.example.invalid",authOrigin:"https://auth.example.invalid"};
const base={environment:"preview",distribution:"store",ios:{simulator:false},autoIncrement:true,env:{EXPO_PUBLIC_API_URL:expected.apiOrigin,EXPO_PUBLIC_SUPABASE_URL:expected.authOrigin}};
const fixture=(profile={},submit={ascAppId:"123456789",appleTeamId:"ABC1234567"})=>({build:{base,qa:{extends:"base",...profile}},submit:{qa:{ios:submit}}});
const run=(profile={},submit,expect=expected)=>inspectIosTestFlight(fixture(profile,submit),"qa",expect);
test("accepts a distinct preview-bound store device build with inherited settings",()=>assert.deepEqual(run(),[]));
test("rejects invalid inheritance, development build, and simulator",()=>{
 assert.match(run({extends:"qa"}).join(" "),/valid/);
 assert.match(run({developmentClient:true}).join(" "),/device/);
 assert.match(run({ios:{simulator:true}}).join(" "),/device/);
});
test("iOS-specific overrides take precedence and cannot point to production",()=>{
 assert.match(run({ios:{env:{EXPO_PUBLIC_API_URL:"https://nowww.co.za"}}}).join(" "),/API origin/);
 assert.match(run({ios:{distribution:"internal"}}).join(" "),/device/);
 assert.match(run({ios:{environment:"production"}}).join(" "),/preview/);
 assert.deepEqual(run({ios:{autoIncrement:"buildNumber"}}),[]);
});
test("rejects an account placeholder, wrong Auth and a production bundle",()=>{
 assert.match(run({},{}).join(" "),/App Store Connect/);
 assert.match(run({env:{EXPO_PUBLIC_SUPABASE_URL:"https://aqqpyfntmpjvonyfaimy.supabase.co"}}).join(" "),/Auth origin/);
 assert.match(run({},undefined,{...expected,resolvedBundle:"co.za.nowww.app"}).join(" "),/bundle identifier/);
 assert.match(run({},undefined,{...expected,bundleId:"co.za.nowww.app",resolvedBundle:"co.za.nowww.app"}).join(" "),/bundle identifier/);
});
