import assert from "node:assert/strict";
import test from "node:test";
import { redirectSystemPath } from "../mobile/app/+native-intent";
import { androidAppLinks } from "../lib/android-app-links";
import { GET } from "../app/.well-known/assetlinks.json/route";

for (const initial of [true, false]) {
  test(`website tracking/chat links reach their native detail screens (${initial ? "cold" : "warm"})`, () => {
    for (const origin of ["https://nowww.co.za", "https://www.nowww.co.za", "nowww:", "nowww-pilot:"]) {
      const prefix = origin.startsWith("https") ? origin : `${origin}/`;
      assert.equal(redirectSystemPath({ path: `${prefix}/track/synthetic-booking`, initial }), "/track?id=synthetic-booking");
      assert.equal(redirectSystemPath({ path: `${prefix}/chat/synthetic-thread`, initial }), "/chat?id=synthetic-thread");
    }
  });
}

test("existing native routes and drafts survive link adaptation without placing a booking", () => {
  for (const path of ["/merchant", "nowww-pilot://merchant", "nowww-pilot:///merchant"]) assert.equal(redirectSystemPath({ path, initial: true }), "/merchant");
  assert.equal(redirectSystemPath({ path: "nowww-pilot:///track/synthetic-booking", initial: true }), "/track?id=synthetic-booking");
  assert.equal(redirectSystemPath({ path: "/track?id=synthetic-booking", initial: true }), "/track?id=synthetic-booking");
  assert.equal(redirectSystemPath({ path: "nowww://ride?pickup=Town&destination=Airport", initial: false }), "/ride?pickup=Town&destination=Airport");
  assert.equal(redirectSystemPath({ path: "/auth/sign-in", initial: true }), "/account");
  assert.equal(redirectSystemPath({ path: "/agent", initial: true }), "/noah");
});

test("malformed, unknown and foreign links fall back without exposing or fetching a reference", () => {
  for (const path of ["https://other.example/track/synthetic", "https://user:password@nowww.co.za/track/synthetic", "http://nowww.co.za/track/synthetic", "https://nowww.co.za:444/track/synthetic", "/track/%ZZ", "/track/a%2Fb", "/track/a%3Fb", "/track/a%23b", "/api/bookings", "nowww://track/a/b", "//other.example/track/synthetic"]) {
    assert.equal(redirectSystemPath({ path, initial: false }), "/");
  }
});

const publishedPaths = "/agent,/track/*";
const first = Array(32).fill("ab").join(":");
const second = Array(32).fill("cd").join(":");

test("Android association requires a complete certificate, reviewed paths and verified native filters", () => {
  for (const value of [undefined, "", "REPLACE_SHA256", "AA:BB", "Z0:".repeat(31) + "Z0"]) {
    assert.equal(androidAppLinks(value, publishedPaths, true), null);
  }
  assert.equal(androidAppLinks(first, publishedPaths), null);
  assert.equal(androidAppLinks(first, "/auth/sign-in,/track/*", true), null);
});

test("Android association preserves production identity and complete certificate rotation metadata", () => {
  const association = androidAppLinks(` ${first},${second},${first} `, publishedPaths, true);
  assert.ok(association);
  assert.equal(association[0].target.package_name, "co.za.nowww.app");
  assert.deepEqual(association[0].target.sha256_cert_fingerprints, [first.toUpperCase(), second.toUpperCase()]);
  assert.deepEqual(association[0].relation, ["delegate_permission/common.handle_all_urls"]);
  assert.equal(androidAppLinks(`${first},invalid`, publishedPaths, true), null);
});

test("actual association route stays a JSON 404 until all release bindings are provided", async () => {
  const names = [
    "ANDROID_APP_LINKS_SHA256_FINGERPRINTS",
    "ANDROID_APP_LINKS_ALLOWED_PATHS",
    "ANDROID_APP_LINKS_NATIVE_FILTERS_VERIFIED",
  ] as const;
  const previous = names.map(name => process.env[name]);
  try {
    for (const name of names) delete process.env[name];
    const absent = GET();
    assert.equal(absent.status, 404);
    assert.equal(absent.headers.get("cache-control"), "no-store");
    assert.ok(absent.headers.get("content-type")?.includes("application/json"));
    process.env[names[0]] = first;
    assert.equal(GET().status, 404);
    process.env[names[1]] = publishedPaths;
    assert.equal(GET().status, 404);
    process.env[names[2]] = "true";
    const configured = GET();
    assert.equal(configured.status, 200);
    const body = await configured.json();
    assert.equal(body[0].target.package_name, "co.za.nowww.app");
  } finally {
    for (const [index, name] of names.entries()) {
      const old = previous[index];
      if (old === undefined) delete process.env[name];
      else process.env[name] = old;
    }
  }
});
