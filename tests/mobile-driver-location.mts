import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * The app's General keeps sending where they are while on a job, and sends a
 * fresh fix before the actions the server checks against it.
 *
 * Found driving the app's job flow: the beat ran only while the status was
 * ONLINE, and a job makes it BUSY, so without "Always" location nothing was
 * sent for the whole job. The customer's map stood still, and "Confirm
 * pickup" with the store's right code was refused with "Update GPS at the
 * pickup or destination before continuing". The fix it did send went after
 * the action, when the server had already checked.
 */
const driver = readFileSync(new URL("../mobile/app/driver.tsx", import.meta.url), "utf8");

test("the location beat runs while on a job, not only while waiting for one", () => {
  const beat = driver.slice(driver.indexOf("While the app is open and online, a fix on the clock"));
  const guard = beat.slice(0, beat.indexOf("setInterval"));
  assert.match(guard, /"BUSY"/, "a General on a job must keep reporting");
});

test("a fresh fix goes before start, arrive and complete", () => {
  const act = driver.slice(driver.indexOf("async function act("));
  const fix = act.indexOf("sendFreshFix()");
  const call = act.indexOf("driverApi.act(");
  assert.ok(fix > 0 && call > 0 && fix < call, "the fix must reach the server before the action it is checked for");
  assert.match(act.slice(0, call), /"start"[\s\S]*"arrive"[\s\S]*"complete"/);
});
