import assert from "node:assert/strict";
import test from "node:test";

/**
 * Whether dispatch can see a driver, as the driver's own screen reports it.
 *
 * The failure this exists for: a driver whose app stopped reporting a position
 * stays "Online" on their screen and silently drops out of every offer. The
 * answer must come from the same rule dispatch applies, never a second copy.
 */
const { dispatchVisibility, freshLocation } = await import("../lib/dispatch");
const { pilotConfig } = await import("../lib/pilot-config");

const config = pilotConfig();
const now = Date.parse("2026-09-23T08:00:00Z");
const ago = (s: number) => new Date(now - s * 1000);
const driver = (over: Record<string, unknown> = {}) => ({
  approvalStatus: "APPROVED", status: "ONLINE", activeJobs: 0,
  currentLat: -29.85, currentLng: 31.02, locationUpdatedAt: ago(10), locationAccuracy: 20,
  ...over,
}) as Parameters<typeof dispatchVisibility>[0];

test("an approved, online, idle driver with a recent fix is visible", () => {
  const v = dispatchVisibility(driver(), now, config);
  assert.deepEqual(v, {
    visible: true, reason: "visible", locationAgeSeconds: 10, freshnessSeconds: config.locationFreshnessSeconds,
    message: "Visible to dispatch. Your location reached NOWWW 10 seconds ago.",
  });
});

test("a fix older than dispatch accepts makes an online driver invisible, and says so", () => {
  const v = dispatchVisibility(driver({ locationUpdatedAt: ago(config.locationFreshnessSeconds + 5) }), now, config);
  assert.equal(v.visible, false);
  assert.equal(v.reason, "stale_location");
  assert.equal(v.locationAgeSeconds, config.locationFreshnessSeconds + 5);
  assert.match(v.message, /^Not receiving offers: NOWWW last had your location \d+ (seconds|minutes) ago\. Keep NOWWW open/);
});

test("every reason has words, and every invisible one says what to do", () => {
  for (const over of [{}, { approvalStatus: "SUBMITTED" }, { status: "OFFLINE" }, { status: "BUSY" }, { locationUpdatedAt: null },
    { locationUpdatedAt: ago(4000) }, { locationAccuracy: 5000 }]) {
    const v = dispatchVisibility(driver(over), now, config);
    assert.ok(v.message.length > 20, v.reason);
    if (/^Not receiving offers/.test(v.message)) assert.match(v.message, /(Keep|Turn on|Turn location)/, v.reason);
  }
  assert.match(dispatchVisibility(driver({ locationUpdatedAt: ago(3 * 60) }), now, config).message, /3 minutes ago/);
});

test("each other reason is named, in the order a driver can act on it", () => {
  assert.equal(dispatchVisibility(driver({ approvalStatus: "SUBMITTED" }), now, config).reason, "not_approved");
  assert.equal(dispatchVisibility(driver({ status: "OFFLINE" }), now, config).reason, "offline");
  assert.equal(dispatchVisibility(driver({ status: "BUSY" }), now, config).reason, "on_job");
  assert.equal(dispatchVisibility(driver({ activeJobs: 1 }), now, config).reason, "on_job");
  assert.equal(dispatchVisibility(driver({ locationUpdatedAt: null }), now, config).reason, "no_location");
  assert.equal(dispatchVisibility(driver({ locationAccuracy: config.locationAccuracyMetres + 1 }), now, config).reason, "imprecise_location");
});

test("visible is exactly dispatch's own freshness rule, never a second opinion", () => {
  // Sweep the age across the boundary: the two must agree at every point.
  for (let s = 0; s <= config.locationFreshnessSeconds * 2; s += 5) {
    const d = driver({ locationUpdatedAt: ago(s) });
    assert.equal(dispatchVisibility(d, now, config).visible, freshLocation(d, now, config), `disagreed at ${s}s`);
  }
});

test("document expiry names the blocker without hiding an active job", () => {
  const documentExpiry = { canReceiveNewJobs: false, reason: "A required driving document has expired. Ask an operator to review a replacement." };
  for (const status of ["ONLINE", "OFFLINE"]) {
    const visibility = dispatchVisibility(driver({ status, documentExpiry }), now, config);
    assert.equal(visibility.visible, false);
    assert.equal(visibility.reason, "documents_ineligible");
    assert.match(visibility.message, /expired.*review a replacement/);
  }
  assert.equal(dispatchVisibility(driver({ status: "BUSY", activeJobs: 1, documentExpiry }), now, config).reason, "on_job");
});

test("the driver API carries it", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(new URL("../app/api/drivers/me/route.ts", import.meta.url), "utf8");
  assert.match(route, /dispatch: dispatchVisibility\(\{ \.\.\.driver, documentExpiry, activeJobs: driver\.bookings\.length \}\)/);
  assert.match(route, /const documentExpiry = await readDriverDocumentExpiry\(identity\.userId\)/);
});

test("both driver apps report on the clock, not only when the driver moves", async () => {
  // Measured on the web page in Chromium, standing still with the page open:
  // the only reports were the ones sent on going online, and 100 s later the
  // server said stale_location while the page still said ONLINE. Movement-only
  // reporting is what failed; each app now also reports on a timer.
  const { readFileSync } = await import("node:fs");
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  const web = read("../app/driver/page.tsx");
  assert.match(web, /const heartbeat=setInterval\(\(\)=>\{[\s\S]*?clearWatch\(watcher\);\s*watcher=watch\(\);/, "the web page no longer refreshes its fix on a timer");
  assert.match(web, /data-dispatch-reason=\{dispatch\.reason\}/, "the web page no longer shows what dispatch sees");

  const app = read("../mobile/app/driver.tsx");
  assert.match(app, /const report = \(\) => \{\s*if \(AppState\.currentState !== "active"\) return;\s*const scope = sync\.capture\(\);\s*void currentPosition\(\)\.then\(\(fix\) => scope\.current\(\) \? reportPosition\(fix, scope\.signal\)/, "the app no longer reports a current account's location while open");
  assert.match(app, /setInterval\(report, REPORT_INTERVAL_MS\)/, "the app no longer reports on a timer while open");
  assert.match(app, /\{dispatch\.message\}/, "the app no longer shows what dispatch sees");

  const location = read("../mobile/src/location.ts");
  assert.match(location, /export const REPORT_DISTANCE_M = 0;/, "background reports are movement-only again");
  assert.match(location, /MIN_REPORT_GAP_MS/, "time-based background reports are no longer throttled");
});
