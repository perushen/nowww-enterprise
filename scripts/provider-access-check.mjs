// Provider reads only. Tokens stay in this process and are never written to
// reports. API bodies/errors are deliberately not logged. Query selections do
// not request emails, environment values, file contents or credentials.
// Expo queries follow eas-cli 24.12.1 AppQuery/UserQuery/EnvironmentVariablesQuery.
// Vercel endpoint follows @vercel/sdk 1.28.43 projectsGetProject.
// Supabase endpoint follows supabase/cli apps/cli-go/pkg/api/client.gen.go.
import { pathToFileURL } from "node:url";

export const BINDING_NAMES = ["EXPO_TOKEN", "EAS_TOKEN", "EAS_PROJECT_ID", "EXPO_OWNER", "GOOGLE_SERVICES_JSON", "VERCEL_TOKEN", "VERCEL_ORG_ID", "VERCEL_PROJECT_ID", "SUPABASE_ACCESS_TOKEN", "SUPABASE_PROJECT_REF"];
const MOBILE_NAMES = ["EXPO_PUBLIC_API_URL", "EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY", "EXPO_PUBLIC_MAPBOX_TOKEN", "GOOGLE_SERVICES_JSON"];
const row = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const uuid = value => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const metadata = list => Object.fromEntries(MOBILE_NAMES.map(name => [name, (Array.isArray(list) ? list : []).filter(item => item?.name === name).map(item => ({ type: ["STRING", "FILE"].includes(item.type) ? item.type : "UNKNOWN", visibility: ["PUBLIC", "SENSITIVE", "SECRET"].includes(item.visibility) ? item.visibility : "UNKNOWN", environments: (Array.isArray(item.environments) ? item.environments : []).filter(environment => ["development", "preview", "production"].includes(environment)) }))]));

/** @param {Record<string, string | undefined>} env @param {typeof fetch} request */
export async function checkProviderAccess(env = process.env, request = fetch) {
  const bindings = Object.fromEntries(BINDING_NAMES.map(name => [name, typeof env[name] === "string" && Boolean(env[name].trim())]));
  const value = name => typeof env[name] === "string" ? env[name].trim() : "";
  async function read(url, token, query, variables) {
    try {
      const response = await request(url, { method: query ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, ...(query ? { "content-type": "application/json" } : {}) }, body: query ? JSON.stringify({ query, variables: variables ?? {} }) : undefined, redirect: "error", signal: AbortSignal.timeout(15000) });
      if (!response.ok) return { ok: false, httpStatus: response.status };
      const body = await response.json();
      if (query && Array.isArray(body?.errors) && body.errors.length) return { ok: false, httpStatus: response.status, graphqlErrors: true };
      return { ok: true, body, httpStatus: response.status };
    } catch { return { ok: false, transportFailed: true }; }
  }
  const failure = result => ({ status: "BOUND_CHECK_FAILED", ...(result.httpStatus ? { httpStatus: result.httpStatus } : {}), ...(result.graphqlErrors ? { graphqlErrors: true } : {}), ...(result.transportFailed ? { transportFailed: true } : {}) });
  const results = {};
  const expoToken = value("EXPO_TOKEN") || value("EAS_TOKEN");
  if (!expoToken) results.expo = { status: "BINDING_MISSING", projectCreated: false, buildStarted: false };
  else {
    const endpoint = "https://api.expo.dev/graphql";
    const apps = [];
    let failureResult;
    let discoveryComplete = true;
    if (value("EAS_PROJECT_ID")) {
      if (!uuid(value("EAS_PROJECT_ID"))) failureResult = { status: "INVALID_PROJECT_ID" };
      else {
        const result = await read(endpoint, expoToken, "query ProviderAppById($appId: String!) { app { byId(appId: $appId) { id slug ownerAccount { name } } } }", { appId: value("EAS_PROJECT_ID") });
        const app = row(row(row(result.body).data).app).byId;
        if (result.ok && uuid(app?.id) && app.slug === "nowww") apps.push(app);
        else failureResult = result.ok ? { status: "MATCHING_PROJECT_NOT_FOUND" } : failure(result);
      }
    } else {
      // Existing projects only. Enumerating account names stays in memory;
      // neither actor identifiers nor account names are emitted to the report.
      const actorResult = await read(endpoint, expoToken, "query ProviderActor { meActor { accounts { name } } }");
      const accounts = row(row(actorResult.body).data).meActor?.accounts;
      if (!actorResult.ok || !Array.isArray(accounts)) failureResult = actorResult.ok ? { status: "AUTHENTICATED_ACTOR_UNAVAILABLE" } : failure(actorResult);
      else {
        const names = value("EXPO_OWNER") ? [value("EXPO_OWNER")] : accounts.map(account => account.name);
        discoveryComplete = names.length <= 20;
        for (const name of names.slice(0, 20)) {
          if (typeof name !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(name)) { discoveryComplete = false; continue; }
          const result = await read(endpoint, expoToken, "query ProviderAppByFullName($fullName: String!) { app { byFullName(fullName: $fullName) { id slug ownerAccount { name } } } }", { fullName: `@${name}/nowww` });
          const app = row(row(row(result.body).data).app).byFullName;
          if (result.ok && uuid(app?.id) && app.slug === "nowww") apps.push(app);
          // An inaccessible/missing app commonly returns GraphQL errors. Do
          // not reinterpret those responses as successful project discovery.
          if (!result.ok) discoveryComplete = false;
        }
      }
    }
    const projectMetadata = [];
    for (const app of apps) {
      const result = await read(endpoint, expoToken, "query ProviderEnvironmentNames($appId: String!) { app { byId(appId: $appId) { environmentVariables { name type visibility environments } ownerAccount { environmentVariables { name type visibility environments } } } } }", { appId: app.id });
      const project = row(row(row(result.body).data).app).byId;
      projectMetadata.push({ projectId: app.id, slugMatches: true, configuredOwnerMatches: value("EXPO_OWNER") ? app.ownerAccount?.name === value("EXPO_OWNER") : null, environmentMetadataRead: result.ok && Boolean(project), projectEnvironment: result.ok ? metadata(project?.environmentVariables) : null, accountEnvironment: result.ok ? metadata(project?.ownerAccount?.environmentVariables) : null });
    }
    results.expo = failureResult ?? { status: apps.length ? "EXISTING_PROJECT_ACCESSIBLE" : "MATCHING_PROJECT_NOT_FOUND", discoveryComplete, projects: projectMetadata, projectCreated: false, buildStarted: false };
  }
  if (!value("VERCEL_TOKEN")) results.vercel = { status: "BINDING_MISSING" };
  else {
    const url = new URL(`https://api.vercel.com/v9/projects/${encodeURIComponent(value("VERCEL_PROJECT_ID") || "nowww-enterprise")}`);
    if (value("VERCEL_ORG_ID")) url.searchParams.set("teamId", value("VERCEL_ORG_ID"));
    const result = await read(url.href, value("VERCEL_TOKEN"));
    results.vercel = result.ok ? { status: typeof result.body?.id === "string" && /^prj_[A-Za-z0-9]+$/.test(result.body.id) ? "PROJECT_ACCESSIBLE" : "PROJECT_RESPONSE_UNVERIFIED", projectId: typeof result.body?.id === "string" && /^prj_[A-Za-z0-9]+$/.test(result.body.id) ? result.body.id : null, expectedNameMatches: result.body?.name === "nowww-enterprise", configurationChanged: false } : failure(result);
  }
  if (!value("SUPABASE_ACCESS_TOKEN")) results.supabase = { status: "BINDING_MISSING" };
  else {
    const result = await read("https://api.supabase.com/v1/projects", value("SUPABASE_ACCESS_TOKEN"));
    if (!result.ok) results.supabase = failure(result);
    else if (!Array.isArray(result.body)) results.supabase = { status: "PROJECT_RESPONSE_UNVERIFIED" };
    else {
      const projects = Array.isArray(result.body) ? result.body : [];
      const matches = projects.filter(project => value("SUPABASE_PROJECT_REF") ? project.id === value("SUPABASE_PROJECT_REF") : typeof project.name === "string" && /nowww/i.test(project.name));
      results.supabase = { status: matches.length ? "EXISTING_PROJECT_ACCESSIBLE" : "MATCHING_PROJECT_NOT_FOUND", projectRefs: matches.map(project => project.id).filter(id => typeof id === "string" && /^[a-z0-9]{20}$/.test(id)), configurationChanged: false };
    }
  }
  return { scope: "selected Actions-bound provider credentials; presence and read-only metadata only", checkedAt: new Date().toISOString(), bindings, results, noSecretsExported: true, noProviderMutations: true, limitations: ["Missing here means not available to this job, not absent from every provider or GitHub secret store", "Environment metadata presence does not prove correctness or download secret/file contents", "No new Expo project, build, signing credential, Vercel deployment or Supabase policy is created"] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report = await checkProviderAccess();
    console.log(JSON.stringify(report, null, 2));
    // Readable through the checks API when private runner log downloads are
    // unavailable. Only fixed binding names, booleans and our status enums.
    if (process.env.GITHUB_ACTIONS === "true") {
      const presence = BINDING_NAMES.map(name => `${name}=${report.bindings[name]}`).join(" ");
      console.log(`::notice title=Provider access::${presence} expo=${report.results.expo.status} vercel=${report.results.vercel.status} supabase=${report.results.supabase.status}`);
    }
  }
  catch { console.error("Provider access diagnostics could not complete; no provider changes were made."); process.exitCode = 1; }
}
