import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { BINDING_NAMES, checkProviderAccess } from "../scripts/provider-access-check.mjs";

const projectId = "00000000-0000-4000-8000-000000000001";
const privateMarker = "private-provider-payload-never-print";
const env = () => ({ EXPO_TOKEN: "synthetic-expo-token", EAS_PROJECT_ID: projectId, EXPO_OWNER: "synthetic-owner", GOOGLE_SERVICES_JSON: "synthetic-file-content", VERCEL_TOKEN: "synthetic-vercel-token", VERCEL_ORG_ID: "team_test", VERCEL_PROJECT_ID: "prj_test", SUPABASE_ACCESS_TOKEN: "synthetic-supabase-token", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst" });

test("missing locally is scoped to this job and performs no provider requests", async () => {
  const report = await checkProviderAccess({}, async () => { throw new Error("Must not contact a provider"); });
  assert.ok(Object.values(report.bindings).every(present => present === false));
  assert.equal(report.results.expo.status, "BINDING_MISSING");
  assert.ok(report.limitations.some(line => line.includes("not absent")));
});
test("bound sessions request only read metadata and sanitize provider payloads", async () => {
  const calls: Array<{ url: string; method?: string; query?: string; token: string | null }> = [];
  const request: typeof fetch = async (input, init) => {
    const url = String(input);
    const query = init?.body ? JSON.parse(String(init.body)).query as string : undefined;
    calls.push({ url, method: init?.method, query, token: new Headers(init?.headers).get("authorization") });
    assert.equal(init?.redirect, "error");
    if (url.includes("api.expo.dev")) {
      assert.ok(query?.startsWith("query "));
      assert.doesNotMatch(query!, /\bmutation\b|\bemail\b|\bvalue\b|includeFileContent|environmentVariablesIncludingSensitive/);
      if (query!.includes("ProviderEnvironmentNames")) return Response.json({ data: { app: { byId: { environmentVariables: [{ name: "EXPO_PUBLIC_SUPABASE_ANON_KEY", type: "STRING", visibility: "PUBLIC", environments: ["preview"], value: privateMarker }, { name: "GOOGLE_SERVICES_JSON", type: "FILE", visibility: "SECRET", environments: ["production"], value: privateMarker }, { name: privateMarker, type: "FILE", value: privateMarker }], ownerAccount: { environmentVariables: [] } } } }, ignored: privateMarker });
      return Response.json({ data: { app: { byId: { id: projectId, slug: "nowww", ownerAccount: { name: "synthetic-owner", email: privateMarker } } } }, ignored: privateMarker });
    }
    assert.equal(init?.method, "GET");
    if (url.includes("api.vercel.com")) return Response.json({ id: "prj_test", name: "nowww-enterprise", env: [{ value: privateMarker }], accountEmail: privateMarker });
    if (url.includes("api.supabase.com")) return Response.json([{ id: "abcdefghijklmnopqrst", name: "NOWWW", database: { password: privateMarker } }]);
    throw new Error("Unexpected endpoint");
  };
  const report = await checkProviderAccess(env(), request);
  assert.equal(report.results.expo.status, "EXISTING_PROJECT_ACCESSIBLE");
  assert.ok("projects" in report.results.expo && report.results.expo.projects);
  assert.equal(report.results.expo.projects[0].environmentMetadataRead, true);
  assert.ok(report.results.expo.projects[0].projectEnvironment);
  assert.deepEqual(report.results.expo.projects[0].projectEnvironment.GOOGLE_SERVICES_JSON, [{ type: "FILE", visibility: "SECRET", environments: ["production"] }]);
  assert.ok("expectedNameMatches" in report.results.vercel);
  assert.equal(report.results.vercel.expectedNameMatches, true);
  assert.ok("projectRefs" in report.results.supabase);
  assert.deepEqual(report.results.supabase.projectRefs, ["abcdefghijklmnopqrst"]);
  assert.doesNotMatch(JSON.stringify(report), /synthetic-expo-token|synthetic-vercel-token|synthetic-supabase-token|synthetic-file-content|synthetic-owner|private-provider-payload/);
  assert.ok(calls.filter(call => call.url.includes("expo")).every(call => call.token === "Bearer synthetic-expo-token"));
  assert.ok(calls.filter(call => call.url.includes("vercel")).every(call => call.token === "Bearer synthetic-vercel-token"));
  assert.ok(calls.filter(call => call.url.includes("supabase")).every(call => call.token === "Bearer synthetic-supabase-token"));
});
test("existing matching Expo app can be discovered with a token and no supplied project ID", async () => {
  const queries: string[] = [];
  const report = await checkProviderAccess({ EAS_TOKEN: "synthetic-alias-token" }, async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    queries.push(body.query);
    if (body.query.includes("ProviderActor")) return Response.json({ data: { meActor: { accounts: [{ name: "synthetic-owner" }], email: privateMarker } } });
    if (body.query.includes("ProviderAppByFullName")) {
      assert.equal(body.variables.fullName, "@synthetic-owner/nowww");
      return Response.json({ data: { app: { byFullName: { id: projectId, slug: "nowww", ownerAccount: { name: "synthetic-owner" } } } } });
    }
    return Response.json({ data: { app: { byId: { environmentVariables: [], ownerAccount: { environmentVariables: [] } } } } });
  });
  assert.ok("projects" in report.results.expo && report.results.expo.projects);
  assert.equal(report.results.expo.projects[0].projectId, projectId);
  assert.equal(report.results.expo.projectCreated, false);
  assert.equal(report.results.expo.buildStarted, false);
  assert.equal(queries.length, 3);
  assert.doesNotMatch(JSON.stringify(report), /synthetic-alias-token|synthetic-owner|private-provider/);
});
test("HTTP and GraphQL refusals never emit bodies or misreport absent credentials", async () => {
  const report = await checkProviderAccess(env(), async url => String(url).includes("expo") ? Response.json({ errors: [{ message: privateMarker }] }) : Response.json({ message: privateMarker }, { status: 403 }));
  assert.equal(report.bindings.EXPO_TOKEN, true);
  assert.equal(report.results.expo.status, "BOUND_CHECK_FAILED");
  assert.ok("graphqlErrors" in report.results.expo);
  assert.equal(report.results.expo.graphqlErrors, true);
  assert.ok("httpStatus" in report.results.vercel);
  assert.equal(report.results.vercel.httpStatus, 403);
  assert.equal(report.results.supabase.status, "BOUND_CHECK_FAILED");
  assert.doesNotMatch(JSON.stringify(report), /private-provider/);
});
test("network exception text, invalid project IDs and malformed provider responses stay private", async () => {
  const invalid = await checkProviderAccess({ EXPO_TOKEN: "synthetic", EAS_PROJECT_ID: privateMarker }, async () => { throw new Error(privateMarker); });
  assert.equal(invalid.results.expo.status, "INVALID_PROJECT_ID");
  assert.doesNotMatch(JSON.stringify(invalid), /private-provider/);
  const failed = await checkProviderAccess({ VERCEL_TOKEN: "synthetic", SUPABASE_ACCESS_TOKEN: "synthetic" }, async url => String(url).includes("supabase") ? Response.json({ unexpected: privateMarker }) : Promise.reject(new Error(privateMarker)));
  assert.ok("transportFailed" in failed.results.vercel);
  assert.equal(failed.results.vercel.transportFailed, true);
  assert.equal(failed.results.supabase.status, "PROJECT_RESPONSE_UNVERIFIED");
  assert.doesNotMatch(JSON.stringify(failed), /private-provider/);
});
test("Actions check is manual, environment scoped and has no exports, uploads or write commands", () => {
  const workflow = readFileSync(new URL("../.github/workflows/provider-access-check.yml", import.meta.url), "utf8");
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /environment: production/);
  assert.match(workflow, /contents: read/);
  assert.match(workflow, /run: node scripts\/provider-access-check\.mjs/);
  for (const name of BINDING_NAMES) assert.ok(workflow.includes(`${name}:`));
  assert.doesNotMatch(workflow, /upload-artifact|GITHUB_OUTPUT|GITHUB_ENV|printenv|env >|secrets\.PAYSTACK|eas (build|init|project:init)|vercel deploy|supabase db push/);
});
