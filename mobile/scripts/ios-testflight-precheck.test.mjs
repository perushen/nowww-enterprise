import assert from "node:assert/strict";
import test from "node:test";
import config, { resolveIosTestFlightQa } from "../app.config.ts";
import { inspectIosTestFlight } from "./ios-testflight-precheck.mjs";

const prodProject = "22222222-2222-4222-8222-222222222222";
const qaProject = "33333333-3333-4333-8333-333333333333";
const prodAuth = "https://production-auth.example.invalid";
const qaApi = "https://qa.example.invalid";
const qaAuth = "https://qa-auth.example.invalid";
const qaBundle = "co.za.nowww.app.qa";
const expected = {
  bundleId: qaBundle, resolvedBundle: qaBundle, apiOrigin: qaApi, authOrigin: qaAuth,
  productionAuthOrigin: prodAuth, projectId: qaProject, productionProjectId: prodProject,
  resolvedProjectId: qaProject, resolvedScheme: "nowww-qa",
};
const env = {
  NOWWW_IOS_QA_BUILD: "true", EAS_BUILD_PROFILE: "ios-testflight-qa", EAS_BUILD_PLATFORM: "ios",
  NOWWW_IOS_QA_BUNDLE_ID: qaBundle, EXPO_PUBLIC_API_URL: qaApi, NOWWW_IOS_QA_API_ORIGIN: qaApi,
  EXPO_PUBLIC_SUPABASE_URL: qaAuth, NOWWW_IOS_QA_AUTH_ORIGIN: qaAuth,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_synthetic_only_key",
  NOWWW_IOS_PRODUCTION_AUTH_ORIGIN: prodAuth, EAS_PROJECT_ID: qaProject,
  NOWWW_IOS_PRODUCTION_EAS_PROJECT_ID: prodProject, NOWWW_IOS_QA_EAS_PROJECT_ID: qaProject,
};
const profile = {
  environment: "preview", distribution: "store", ios: { simulator: false, image: "macos-tahoe-26.5-xcode-26.6" },
  autoIncrement: true, env,
};
const eas = { build: { base: profile, "ios-testflight-qa": { extends: "base" } },
  submit: { "ios-testflight-qa": { ios: { ascAppId: "123456789", appleTeamId: "ABC1234567" } } } };
const withEnv = (next, fn) => {
  const old = process.env; process.env = next;
  try { return fn(); } finally { process.env = old; }
};
const context = { config: { extra: { eas: { projectId: prodProject } } }, projectRoot: "/tmp/nowww-ios-test-no-firebase" };
test("unflagged config retains the production identity and Android package", () => {
  const updates = "https://updates.example.invalid";
  const cfg = withEnv({ EAS_BUILD_PROFILE: "production", EAS_UPDATE_URL: updates }, () => config(context));
  assert.equal(cfg.ios.bundleIdentifier, "co.za.nowww.app");
  assert.equal(cfg.android.package, "co.za.nowww.app");
  assert.equal(cfg.scheme, "nowww");
  assert.equal(cfg.extra.apiUrl, "https://nowww.co.za");
  assert.equal(cfg.extra.eas.projectId, prodProject);
  assert.equal(cfg.updates.url, updates);
});
test("explicit preview iOS QA resolves separate app, scheme, origin and project", () => {
  const cfg = withEnv(env, () => config(context));
  assert.equal(cfg.ios.bundleIdentifier, qaBundle);
  assert.equal(cfg.extra.apiUrl, qaApi);
  assert.equal(cfg.extra.eas.projectId, qaProject);
  assert.equal(cfg.scheme, "nowww-qa");
  assert.equal(cfg.name, "NOWWW QA");
  assert.equal(cfg.android.package, "co.za.nowww.app");
  assert.equal(cfg.updates.url, undefined);
});
test("requires explicit iOS QA flag and refuses cross-profile/platform usage", () => {
  assert.throws(() => resolveIosTestFlightQa({ EAS_BUILD_PROFILE: "ios-testflight-qa" }, prodProject), /explicit/);
  for (const override of [{ NOWWW_IOS_QA_BUILD: "True" }, { EAS_BUILD_PROFILE: "production" }, { EAS_BUILD_PLATFORM: "android" }])
    assert.throws(() => resolveIosTestFlightQa({ ...env, ...override }, prodProject), /restricted/);
});
test("rejects unsafe bundle, actual origins and Auth credentials without echoing them", () => {
  const check = next => resolveIosTestFlightQa({ ...env, ...next }, prodProject);
  assert.throws(() => check({ NOWWW_IOS_QA_BUNDLE_ID: "co.za.nowww.app" }), /bundle/);
  for (const api of ["https://nowww.co.za", "https://nowww-enterprise-preview.vercel.app", "http://localhost", "https://qa.example.invalid/a", "https://user:token@qa.example.invalid", "https://qa.example.invalid?key=preview"])
    assert.throws(() => check({ EXPO_PUBLIC_API_URL: api, NOWWW_IOS_QA_API_ORIGIN: api }), /isolated/);
  assert.throws(() => check({ EXPO_PUBLIC_SUPABASE_URL: prodAuth, NOWWW_IOS_QA_AUTH_ORIGIN: prodAuth }), /isolated/);
  assert.throws(() => check({ EXPO_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_synthetic" }), /public Auth key/);
  const jwt = role => "test." + Buffer.from(JSON.stringify({ role })).toString("base64url") + ".test";
  assert.throws(() => check({ EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt("service_role") }), /public Auth key/);
  assert.equal(check({ EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt("anon") }).bundleIdentifier, qaBundle);
});
test("rejects default/production Expo project even if QA approval is mis-entered", () => {
  assert.throws(() => resolveIosTestFlightQa({ ...env, EAS_PROJECT_ID: prodProject, NOWWW_IOS_QA_EAS_PROJECT_ID: prodProject }, prodProject), /separate QA Expo/);
});
test("precheck confirms pinned SDK-compatible EAS profile and resolved iOS identity", () => {
  const run = (patch = {}, exp = expected, override = {}) =>
    inspectIosTestFlight({...eas, build:{...eas.build, "ios-testflight-qa":{extends:"base", ...patch}},...override},"ios-testflight-qa",exp);
  assert.deepEqual(run(), []);
  assert.match(run({ ios: { image:"latest" }}).join(" "), /Xcode 26/);
  assert.match(run({ extends:"ios-testflight-qa" }).join(" "), /valid/);
  assert.match(run({ ios:{simulator:true} }).join(" "), /device/);
  assert.match(run({ ios:{env:{EXPO_PUBLIC_API_URL:"https://nowww.co.za"}} }).join(" "), /API origin/);
  assert.match(run({}, { ...expected, resolvedBundle:"co.za.nowww.app" }).join(" "), /bundle/);
  assert.match(run({}, { ...expected, resolvedScheme:"nowww" }).join(" "), /scheme/);
  assert.match(run({}, expected, {submit:{}}).join(" "), /App Store Connect/);
});
