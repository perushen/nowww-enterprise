import { readFile } from "node:fs/promises";

// This switch never changes the existing APK or production build path.
// A non-production API and the approved NOWWW staging auth project are both mandatory.
export async function ridePushRehearsal(env, origin) {
  if (env.NOWWW_RIDE_PUSH_REHEARSAL !== "1") return null;
  if (!/^nowww-private-rehearsal-[a-z0-9]+-om3gaholdings-projects\.vercel\.app$/.test(origin.hostname) ||
      origin.protocol !== "https:" || origin.port || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash) throw new Error("Use the designated private staging origin");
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
  return { file, supabaseOrigin: "https://zrjnxfwehbitqwzerwli.supabase.co" };
}
