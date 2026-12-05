import { readFile } from "node:fs/promises";

// A staging invocation must not silently fall back to a production-origin
// diagnostic APK when a build flag is mistyped or missing.
export function assertRidePushBuildMode(env, args) {
  if (args.length && (args.length !== 1 || args[0] !== "--staging-preflight")) {
    throw new Error("Only --staging-preflight is supported");
  }
  const preflight = args.length === 1;
  const configured = ["NOWWW_STAGING_EXPO_PROJECT_ID", "NOWWW_STAGING_FIREBASE_CONFIG", "NOWWW_STAGING_FIREBASE_PROJECT"]
    .some(name => env[name] !== undefined);
  if (env.NOWWW_RIDE_PUSH_REHEARSAL === "1") return preflight;
  if (preflight || configured || ![undefined, "", "0"].includes(env.NOWWW_RIDE_PUSH_REHEARSAL)) {
    throw new Error("Staging checks or bindings require NOWWW_RIDE_PUSH_REHEARSAL=1");
  }
  return false;
}

// This switch never changes the existing APK or production build path.
// A non-production API and the approved NOWWW staging auth project are both mandatory.
export async function ridePushRehearsal(env, origin) {
  if (env.NOWWW_RIDE_PUSH_REHEARSAL !== "1") return null;
  if (!/^nowww-private-rehearsal-[a-z0-9]+-om3gaholdings-projects\.vercel\.app$/.test(origin.hostname) ||
      origin.protocol !== "https:" || origin.port || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash) throw new Error("Use the designated private staging origin");
  const expoProjectId = env.NOWWW_STAGING_EXPO_PROJECT_ID?.toLowerCase();
  if (!expoProjectId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(expoProjectId) ||
      expoProjectId === "153effdb-7222-468e-a3cb-2d5c18ab2bbc") throw new Error("Set a separate staging Expo project ID");
  const supplied = env.NOWWW_STAGING_FIREBASE_CONFIG;
  const project = env.NOWWW_STAGING_FIREBASE_PROJECT;
  if (!supplied || !project || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) throw new Error("Supply the approved staging Firebase configuration");
  const file = await readFile(supplied);
  if (file.length > 128 * 1024) throw new Error("Not a Firebase client configuration");
  const data = JSON.parse(file.toString("utf8"));
  if (data.project_info?.project_id !== project || !/^\d+$/.test(data.project_info?.project_number ?? "")) throw new Error("Firebase project mismatch");
  const clients = Array.isArray(data.client) ? data.client : [];
  const pilot = clients.filter(c => c?.client_info?.android_client_info?.package_name === "co.za.nowww.app.pilot");
  if (pilot.length !== 1 || !/^1:\d+:android:[A-Za-z0-9]+$/.test(pilot[0]?.client_info?.mobilesdk_app_id ?? "") ||
      !pilot[0]?.client_info?.mobilesdk_app_id?.startsWith("1:" + data.project_info.project_number + ":android:")) throw new Error("Firebase configuration must match the pilot package");
  if (!Array.isArray(pilot[0].api_key) ||
      !/^AIza[\w-]{35}$/.test(pilot[0].api_key[0]?.current_key ?? "")) {
    throw new Error("The pilot Firebase client needs a Google API key");
  }
  return { file, expoProjectId, apiOrigin: origin.origin, supabaseOrigin: "https://zrjnxfwehbitqwzerwli.supabase.co" };
}

export function verifyRidePushExpoConfig(config, selected) {
  if (config?.extra?.eas?.projectId !== selected.expoProjectId ||
      config?.extra?.apiUrl !== selected.apiOrigin ||
      config?.android?.package !== "co.za.nowww.app.pilot" ||
      (config.android.intentFilters?.length ?? 0) !== 0 ||
      config?.updates?.enabled !== false || config?.updates?.url) {
    throw new Error("APK does not contain the isolated Expo binding");
  }
}
