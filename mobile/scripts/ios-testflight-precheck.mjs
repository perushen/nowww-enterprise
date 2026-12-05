import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
function httpsOrigin(raw) {
  try {
    const u=new URL(raw);
    return u.protocol==="https:" && !u.username && !u.password && !u.search && !u.hash &&
      u.pathname==="/" && !u.port ? u.origin : null;
  } catch { return null; }
}
const productionOrigins=new Set(["https://nowww.co.za","https://www.nowww.co.za","https://nowww-enterprise.vercel.app",
  "https://nowww-enterprise-om3gaholdings-projects.vercel.app","https://aqqpyfntmpjvonyfaimy.supabase.co"]);
export function inspectIosTestFlight(eas, name, expected, environment={}) {
  const issues=[];
  function resolve(id, stack=[]) {
    const profile=Object.hasOwn(eas?.build ?? {},id) ? eas.build[id] : null;
    if (!profile || typeof profile!=="object" || Array.isArray(profile) || stack.includes(id) || stack.length>16) throw Error("Invalid profile inheritance");
    if (!profile.extends) return profile;
    const base=resolve(profile.extends,[...stack,id]);
    return {...base,...profile,ios:{...base.ios,...profile.ios,env:{...base.ios?.env,...profile.ios?.env}},env:{...base.env,...profile.env}};
  }
  let build;
  try { build=resolve(name); }
  catch { return ["No valid iOS TestFlight build profile."]; }
  const submit=eas.submit?.[name]?.ios;
  build={...build,...build.ios,env:{...build.env,...build.ios?.env}};
  if(build.distribution!=="store" || build.simulator!==false || build.developmentClient===true)
    issues.push("Require a non-development iOS device build with store distribution and simulator disabled.");
  if(build.environment!=="preview") issues.push("Bind the TestFlight build explicitly to the preview EAS environment.");
  if(build.autoIncrement!==true&&build.autoIncrement!=="buildNumber") issues.push("Enable a distinct, incrementing TestFlight build number.");
  if(build.bundleIdentifier && build.bundleIdentifier!==expected.bundleId)
    issues.push("The profile bundle identifier differs from the approved staging app.");
  if(!/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(expected.bundleId??"")||expected.bundleId==="co.za.nowww.app"||expected.resolvedBundle!==expected.bundleId)
    issues.push("Resolved Expo bundle identifier is not a separate approved staging app.");
  const api=httpsOrigin(build.env?.EXPO_PUBLIC_API_URL ?? environment.EXPO_PUBLIC_API_URL);
  const auth=httpsOrigin(build.env?.EXPO_PUBLIC_SUPABASE_URL ?? environment.EXPO_PUBLIC_SUPABASE_URL);
  if(!api || api!==httpsOrigin(expected.apiOrigin) || productionOrigins.has(api) || /^https:\/\/nowww-enterprise-.*\.vercel\.app$/.test(api))
    issues.push("Effective API origin is not the approved non-production QA API.");
  if(!auth || auth!==httpsOrigin(expected.authOrigin)||productionOrigins.has(auth))
    issues.push("Effective Auth origin is not the approved isolated QA Auth project.");
  if(!/^[0-9]+$/.test(String(submit?.ascAppId??"")))
    issues.push("Bind submission to the existing App Store Connect numeric app identifier, not a placeholder.");
  if(!/^[A-Z0-9]{10}$/.test(String(submit?.appleTeamId??"")))
    issues.push("Bind submission to the authorized Apple team identifier, not a placeholder.");
  if(typeof submit?.appleId==="string" && submit.appleId.startsWith("REPLACE_"))
    issues.push("Remove the stale Apple ID placeholder before submission.");
  return issues;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [file,profile]=process.argv.slice(2);
  try {
    if(!file||!profile||process.argv.length!==4)throw new Error("Usage: node mobile/scripts/ios-testflight-precheck.mjs mobile/eas.json QA_PROFILE");
    const issues=inspectIosTestFlight(JSON.parse(readFileSync(file,"utf8")),profile,{
      bundleId:process.env.NOWWW_IOS_QA_BUNDLE_ID,resolvedBundle:process.env.NOWWW_IOS_QA_RESOLVED_BUNDLE_ID,
      apiOrigin:process.env.NOWWW_IOS_QA_API_ORIGIN,authOrigin:process.env.NOWWW_IOS_QA_AUTH_ORIGIN,
    },process.env);
    if(issues.length){for(const issue of issues)console.error(issue);process.exitCode=1}
    else console.log("iOS TestFlight configuration precheck passed. No account, signing or device proof was performed.");
  } catch { console.error("Could not read the requested EAS profile. Pass a local eas.json path and profile name.");process.exitCode=1 }
}
