import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { androidAppLinks } from "../lib/android-app-links";
import { appleAppLinks } from "../lib/apple-app-links";
import { customerAppLinkPaths } from "../lib/mobile-app-link-paths";
import { GET as androidRoute } from "../app/.well-known/assetlinks.json/route";
import { GET as appleRoute } from "../app/.well-known/apple-app-site-association/route";

const fingerprint = (label: string) => createHash("sha256").update(label).digest("hex").match(/../g)!.join(":");
const cert = fingerprint("synthetic only, not an app signing certificate");
const rotated = fingerprint("synthetic rotation certificate");
const team = "TESTTEAM42";
const bundle = "co.za.nowww.app";
const paths = "/agent,/ride,/track/*";
const bindings = {
  ANDROID_APP_LINKS_SHA256_FINGERPRINTS: cert,
  ANDROID_APP_LINKS_ALLOWED_PATHS: paths,
  ANDROID_APP_LINKS_NATIVE_FILTERS_VERIFIED: "true",
  IOS_APP_LINKS_TEAM_ID: team,
  IOS_APP_LINKS_BUNDLE_ID: bundle,
  IOS_APP_LINKS_ALLOWED_PATHS: paths,
  IOS_APP_LINKS_NATIVE_ENTITLEMENT_VERIFIED: "true",
};

function responses(overrides: Partial<Record<keyof typeof bindings, string>> = {}) {
  const saved = new Map(Object.keys(bindings).map(key => [key, process.env[key]]));
  try {
    for (const key of saved.keys()) delete process.env[key];
    for (const [key, value] of Object.entries(overrides)) if (value !== undefined) process.env[key] = value;
    return [androidRoute(), appleRoute()];
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("public navigation list is explicit; sensitive, broad or ambiguous paths reject whole list", () => {
  assert.deepEqual(customerAppLinkPaths(" /agent, /ride, /track/* "), ["/agent", "/ride", "/track/*"]);
  for (const value of [undefined, "", "/", "/*", "/admin/**", "/auth/sign-in", "/account", "/checkout", "/api/*",
    "/merchant", "/driver", "/agent/review", "/agent,/delete-account", "/track/*/delete", "/offers?x=y", "%2Fagent",
    "/agent,", "/agent,/agent,/agent,/agent,/agent,/agent"]) {
    assert.equal(customerAppLinkPaths(value), null, value);
  }
});

test("Android refuses missing proof, blank cert positions, fake format and broad routes", () => {
  assert.equal(androidAppLinks(cert, paths), null);
  assert.equal(androidAppLinks(undefined, paths, true), null);
  assert.equal(androidAppLinks("not-a-hash", paths, true), null);
  assert.equal(androidAppLinks(cert + ",", paths, true), null);
  assert.equal(androidAppLinks(cert, "/agent,/*", true), null);
});

test("Android emits release package, normalized deduplicated cert metadata and terminal dynamic deny rule", () => {
  const statements = androidAppLinks([cert, cert.toUpperCase(), rotated].join(","), paths, true);
  assert.ok(statements);
  const statement = statements[0];
  assert.deepEqual(statement.target, { namespace: "android_app", package_name: bundle,
    sha256_cert_fingerprints: [cert.toUpperCase(), rotated.toUpperCase()] });
  const relation = "delegate_permission/common.handle_all_urls";
  assert.deepEqual(statement.relation, [relation]);
  assert.deepEqual(statement.relation_extensions[relation].dynamic_app_link_components,
    [{ "/": "/agent" }, { "/": "/ride" }, { "/": "/track/*" }, { "/": "*", exclude: true }]);
});

test("Apple requires the approved exact bundle and native entitlement attestation", () => {
  assert.equal(appleAppLinks(team, bundle, paths), null);
  assert.equal(appleAppLinks(team.toLowerCase(), bundle, paths, true), null);
  assert.equal(appleAppLinks(team, bundle + ".qa", paths, true), null);
  assert.equal(appleAppLinks(team, bundle, "/agent,/auth", true), null);
  assert.deepEqual(appleAppLinks(team, bundle, paths, true), { applinks: {
    details: [{ appIDs: [team + "." + bundle], components: [{ "/": "/agent" }, { "/": "/ride" }, { "/": "/track/*" }] }],
  } });
});

test("both unconfigured or partially configured HTTP handlers fail closed without cache or redirect", async () => {
  for (const response of [...responses(), ...responses({ ANDROID_APP_LINKS_SHA256_FINGERPRINTS: cert, IOS_APP_LINKS_TEAM_ID: team })]) {
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("location"), null);
    assert.deepEqual(await response.json(), { error: "App association is not configured" });
  }
});

test("both synthetic enabled handlers return JSON with finite public caching and no redirect", async () => {
  const [android, apple] = responses(bindings);
  for (const response of [android, apple]) {
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/);
    assert.equal(response.headers.get("cache-control"), "public, max-age=300");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("location"), null);
  }
  assert.deepEqual(await android.json(), androidAppLinks(cert, paths, true));
  assert.deepEqual(await apple.json(), appleAppLinks(team, bundle, paths, true));
});
