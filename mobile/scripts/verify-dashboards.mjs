/** Synthetic-provider checks of the actual Metro-rendered merchant/General screens.
 * Start a fresh bundler with the explicitly synthetic bindings in docs/MOBILE.md.
 * This checks RN-web UI logic, not handset GPS, push, provider auth or real orders.
 */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const BASE = process.env.NATIVE_DASHBOARD_BASE || "http://127.0.0.1:8082";
const API = "http://127.0.0.1:59999";
const AUTH = "http://127.0.0.1:59998";
const STORAGE = "sb-127-auth-token";
const output = new URL("../../coverage/native-dashboards/", import.meta.url);
const isLoopback = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
assert.ok(isLoopback(BASE), "This harness accepts a loopback Metro only.");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.SMOKE_CHROMIUM || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const results = [];

function session(id = "00000000-0000-4000-8000-000000000001") {
  const encoded = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const expires = Math.floor(Date.now() / 1000) + 7200;
  return {
    access_token: `${encoded({ alg: "HS256", typ: "JWT" })}.${encoded({ sub: id, exp: expires, aud: "authenticated" })}.synthetic-signature`,
    refresh_token: "synthetic-local-refresh", expires_at: expires, expires_in: 7200, token_type: "bearer",
    user: { id, aud: "authenticated", role: "authenticated", email: "synthetic@example.invalid", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  };
}

function fixture() {
  return {
    role: "VENDOR", profileReads: 0, actionFails: true, payoutFails: true, feedFails: false, approval: "APPROVED",
    status: "ONLINE", merchantStatus: "PENDING", delayed: null, delayNext: false,
    jobStatus: "ASSIGNED", jobType: "DELIVERY", expired: false, holdAction: false, actionResponse: null,
  };
}

async function open(kind, theme, state = fixture()) {
  state.role = kind === "merchant" ? "VENDOR" : "DRIVER";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: theme, permissions: ["geolocation"], geolocation: { latitude: -30.2, longitude: 30.8, accuracy: 5 } });
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: STORAGE, value: session() });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", () => errors.push("A screen raised an unhandled runtime error."));
  const reply = (route, data, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" }, body: JSON.stringify(data) });
  await context.route("**/*", async (route) => {
    const request = route.request(); const url = new URL(request.url()); const path = url.pathname;
    if (url.origin === new URL(BASE).origin) return route.continue();
    if (url.origin === AUTH) {
      if (path.endsWith("/logout")) return reply(route, {});
      return reply(route, { error: "Synthetic auth service is isolated" }, 503);
    }
    if (url.origin !== API) return route.abort("blockedbyclient");
    if (request.method() === "OPTIONS") return reply(route, {});
    if (request.method() !== "GET") {
      if (path === "/api/drivers/me") return reply(route, { ok: true }); // Synthetic foreground GPS only.
      if (state.holdAction) {
        state.actionResponse = () => reply(route, { error: "Synthetic action unavailable. Retry when the service returns." }, 503);
        return;
      }
      if (state.actionFails) return reply(route, { error: "Synthetic action unavailable. Retry when the service returns." }, 503);
      if (path === "/api/vendors/orders/ack") state.merchantStatus = JSON.parse(request.postData() || "{}").action === "prepare" ? "PREPARING" : "READY";
      if (path === "/api/drivers/jobs") {
        const action = JSON.parse(request.postData() || "{}").action;
        state.jobStatus = action === "start" ? "IN_PROGRESS" : action === "arrive" ? "ARRIVED" : "COMPLETED";
      }
      return reply(route, { ok: true });
    }
    const denied = (kind === "merchant" && state.role !== "VENDOR") || (kind === "driver" && state.role !== "DRIVER");
    if (denied) return reply(route, { error: "This synthetic account does not have that role" }, 403);
    if (path === "/api/vendors/me") {
      state.profileReads++;
      const data = {
        vendor: { id: "synthetic-vendor", businessName: "Synthetic pilot shop", approvalStatus: state.approval, proposalOnly: false, products: [{ id: "synthetic-product", name: "Synthetic checked item", price: 12, available: true, priceConfirmed: false }] },
        recentDemand: [{ id: "synthetic-order", type: "GROCERY", status: "PENDING", total: 12, paymentStatus: "PAID", merchantStatus: state.merchantStatus, fulfillment: "delivery", createdAt: new Date().toISOString(), aiAgentLog: { items: [{ name: "Synthetic item", quantity: 1 }] } }],
        metrics: { productCount: 1, weekDemand: 1, weekGmvPaid: 12 },
      };
      if (state.delayNext) {
        state.delayNext = false;
        state.delayed = async () => { try { await reply(route, data); } catch { /* Cancelled stale fixture request. */ } };
        return;
      }
      return reply(route, data);
    }
    if (path === "/api/notifications") return reply(route, { notifications: [], unreadCount: 0 });
    if (path === "/api/vendors/payouts") return state.payoutFails ? reply(route, { error: "Synthetic payout read unavailable" }, 503) : reply(route, { balance: { owedCents: 1200, unsettledCents: 0, inFlightCents: 0, readyCents: 1200, paidCents: 0, currency: "ZAR" }, recent: [] });
    if (path === "/api/drivers/me") {
      state.profileReads++;
      return reply(route, { driver: { id: "synthetic-driver", vehicle: "Synthetic test vehicle", status: state.status, approvalStatus: state.approval, approvalNote: null, rideProduct: "go", bookings: state.jobStatus === "NONE" || state.jobStatus === "COMPLETED" ? [] : [{ id: "synthetic-job", type: state.jobType, status: state.jobStatus, earnCents: 1200, user: { name: "Synthetic passenger" }, pickup: { address: "Synthetic pickup" }, dropoff: { address: "Synthetic destination" } }] }, onboarded: true, dispatch: { visible: true, reason: "visible", locationAgeSeconds: 0, freshnessSeconds: 90, message: "Synthetic dispatch visibility" } });
    }
    if (path === "/api/drivers/jobs") return state.feedFails ? reply(route, { error: "Synthetic feed read unavailable" }, 503) : reply(route, { jobs: state.jobStatus === "NONE" ? [{ id: "synthetic-offer", type: "RIDE", pickup: { address: "Synthetic pickup" }, dropoffArea: "Synthetic area", earnCents: 1200, claimable: true, offer: { expiresAt: new Date(Date.now() + (state.expired ? -10000 : 300000)).toISOString(), wave: 1 } }] : [] });
    if (path === "/api/drivers/earnings") return reply(route, { earnings: { today: { trips: 1, gross: 12, net: 12 }, week: { trips: 1, gross: 12, net: 12 }, allTime: { trips: 1, gross: 12, net: 12 }, keepRate: 1, currency: "ZAR" }, recent: [] });
    if (path === "/api/me") return reply(route, { user: { id: session().user.id, role: state.role } });
    return reply(route, { error: "No synthetic fixture for this endpoint" }, 404);
  });
  await page.clock.install();
  await page.goto(`${BASE}/${kind}`, { waitUntil: "load", timeout: 120000 });
  await visible(page, kind === "merchant" ? "Synthetic pilot shop" : "Synthetic test vehicle");
  const heading = page.getByText(kind === "merchant" ? "Synthetic pilot shop" : "General", { exact: true }).first();
  assert.equal(await heading.evaluate((node) => getComputedStyle(node).color), theme === "dark" ? "rgb(237, 242, 245)" : "rgb(25, 33, 39)", "Native screen did not apply its theme text colour");
  await observeDashboardPollTimers(page);
  return { page, context, state, errors };
}

async function observeDashboardPollTimers(page) {
  await page.evaluate(() => {
    const timers = new Set();
    const originalSet = window.setTimeout.bind(window);
    const originalClear = window.clearTimeout.bind(window);
    window.__nativeDashboardPollTimers = timers;
    window.setTimeout = (callback, delay, ...args) => {
      // The actual dashboardPoll callback, not auth retries, request deadlines,
      // GPS timeouts or the General's clock. Preserve the installed fake clock.
      if (delay !== 10000 || typeof callback !== "function" || !/^\(\)\s*=>\s*void\s+refresh\(\)\s*$/.test(String(callback))) {
        return originalSet(callback, delay, ...args);
      }
      const handle = originalSet(function (...values) {
        timers.delete(handle);
        callback.apply(this, values);
      }, delay, ...args);
      timers.add(handle);
      return handle;
    };
    window.clearTimeout = (handle) => {
      timers.delete(handle);
      return originalClear(handle);
    };
  });
}

async function waitForDashboardPoll(page) {
  // The action error renders before finishAction's refresh settles. Advancing
  // time then can miss the next poll because its timer has not been scheduled.
  // beginAction clears old timers, so this observes the post-action refresh.
  try {
    await page.waitForFunction(() => window.__nativeDashboardPollTimers.size > 0, undefined, { timeout: 6000 });
  } catch {
    throw new Error("The post-action dashboard refresh did not schedule its next poll");
  }
}

async function visible(page, text) {
  await page.waitForFunction((value) => document.body.innerText.includes(value), text, { timeout: 15000 });
}
async function waitFor(read, message) {
  const end = Date.now() + 6000;
  while (!read()) { assert.ok(Date.now() < end, message); await new Promise((resolve) => setTimeout(resolve, 25)); }
}
async function check(name, theme, run) {
  const result = { name, theme, passed: false };
  try { await run(); result.passed = true; console.log(`PASS ${theme} ${name}`); }
  catch (error) {
    result.error = error.message.split("\n")[0].slice(0, 200);
    console.log(`FAIL ${theme} ${name}: ${result.error}`);
    if (process.env.GITHUB_ACTIONS === "true") console.log(`::error title=Native dashboard browser::${theme} ${name} failed: ${result.error}`);
  }
  results.push(result);
}

try {
  for (const theme of ["light", "dark"]) {
    await check("merchant-partial-reads-action-error-retry", theme, async () => {
      const { page, context, state, errors } = await open("merchant", theme);
      try {
        await visible(page, "Payouts could not update.");
        await page.getByRole("button", { name: "Accept & prepare", exact: true }).first().click();
        await visible(page, "Synthetic action unavailable.");
        await waitForDashboardPoll(page);
        const reads = state.profileReads; await page.clock.fastForward(11000);
        await waitFor(() => state.profileReads > reads, "Merchant poll did not resume");
        await visible(page, "Synthetic action unavailable.");
        state.payoutFails = false;
        await page.getByRole("button", { name: "Retry updates", exact: true }).click();
        await visible(page, "Your payouts"); await visible(page, "Synthetic action unavailable.");
        assert.deepEqual(errors, []);
        await page.screenshot({ path: new URL(`merchant-${theme}.png`, output).pathname, fullPage: true });
      } finally { await context.close(); }
    });
    await check("merchant-late-read-cancelled-before-prepare", theme, async () => {
      const { page, context, state } = await open("merchant", theme);
      try {
        state.actionFails = false; state.delayNext = true;
        await page.clock.fastForward(11000); await waitFor(() => state.delayed, "No delayed merchant read");
        await page.getByRole("button", { name: "Accept & prepare", exact: true }).first().click();
        await visible(page, "Ready for pickup"); await state.delayed();
        await page.waitForTimeout(100);
        assert.equal(await page.getByRole("button", { name: "Accept & prepare", exact: true }).count(), 0);
      } finally { await context.close(); }
    });
    await check("merchant-account-change-retires-private-panels", theme, async () => {
      const { page, context, state } = await open("merchant", theme);
      try {
        state.role = "USER";
        const replacement = session("00000000-0000-4000-8000-000000000002");
        await page.evaluate(({ key, value }) => {
          localStorage.setItem(key, JSON.stringify(value));
          const channel = new BroadcastChannel(key); channel.postMessage({ event: "SIGNED_IN", session: value }); channel.close();
        }, { key: STORAGE, value: replacement });
        await visible(page, "This is for store owners");
        assert.ok(!(await page.locator("body").innerText()).includes("Synthetic pilot shop"));
        assert.equal(await page.getByRole("button", { name: "Accept & prepare", exact: true }).count(), 0);
      } finally { await context.close(); }
    });
    await check("general-action-error-partial-feed-and-retry", theme, async () => {
      const state = fixture(); state.feedFails = true;
      const { page, context, errors } = await open("driver", theme, state);
      try {
        await visible(page, "Job offers could not update.");
        await page.getByRole("textbox", { name: "Pickup code", exact: true }).fill("123456");
        await page.getByRole("button", { name: "Confirm pickup", exact: true }).click();
        await visible(page, "Synthetic action unavailable.");
        await waitForDashboardPoll(page);
        const reads = state.profileReads; await page.clock.fastForward(11000);
        await waitFor(() => state.profileReads > reads, "General poll did not resume");
        await visible(page, "Synthetic action unavailable.");
        state.feedFails = false;
        await page.getByRole("button", { name: "Retry updates", exact: true }).click();
        await visible(page, "Synthetic action unavailable.");
        assert.deepEqual(errors, []);
        await page.screenshot({ path: new URL(`general-${theme}.png`, output).pathname, fullPage: true });
      } finally { await context.close(); }
    });
    await check("merchant-pending-action-locks-price-selection", theme, async () => {
      const state = fixture(); state.holdAction = true;
      const { page, context } = await open("merchant", theme, state);
      try {
        await page.getByRole("button", { name: "Accept & prepare", exact: true }).first().click();
        await waitFor(() => state.actionResponse, "Merchant action did not begin");
        assert.equal(await page.getByRole("checkbox").first().isEnabled(), false);
        await state.actionResponse(); await visible(page, "Synthetic action unavailable.");
        const item = page.getByRole("checkbox").first();
        assert.equal(await item.isEnabled(), true);
        assert.equal(await item.isChecked(), false);
        assert.equal(await page.getByRole("button", { name: "Select prices to confirm" }).isEnabled(), false);
        await item.click();
        assert.equal(await page.getByRole("button", { name: "Confirm 1 price", exact: true }).isEnabled(), true);
      } finally { await context.close(); }
    });
    await check("general-pending-action-locks-code", theme, async () => {
      const state = fixture(); state.holdAction = true;
      const { page, context } = await open("driver", theme, state);
      try {
        await page.getByRole("textbox", { name: "Pickup code", exact: true }).fill("123456");
        await page.getByRole("button", { name: "Confirm pickup", exact: true }).click();
        await waitFor(() => state.actionResponse, "General action did not begin");
        assert.equal(await page.getByRole("textbox", { name: "Pickup code", exact: true }).isEditable(), false);
        await state.actionResponse(); await visible(page, "Synthetic action unavailable.");
        assert.equal(await page.getByRole("textbox", { name: "Pickup code", exact: true }).isEditable(), true);
      } finally { await context.close(); }
    });
    await check("general-account-change-clears-private-job", theme, async () => {
      const { page, context, state } = await open("driver", theme);
      try {
        await visible(page, "Synthetic passenger"); state.role = "USER";
        await page.evaluate(({ key, value }) => {
          localStorage.setItem(key, JSON.stringify(value));
          const channel = new BroadcastChannel(key); channel.postMessage({ event: "SIGNED_IN", session: value }); channel.close();
        }, { key: STORAGE, value: session("00000000-0000-4000-8000-000000000003") });
        await visible(page, "Jobs are for Generals");
        assert.ok(!(await page.locator("body").innerText()).includes("Synthetic passenger"));
        assert.equal(await page.getByRole("textbox", { name: "Pickup code", exact: true }).count(), 0);
      } finally { await context.close(); }
    });
    await check("general-ride-completion-needs-no-delivery-code", theme, async () => {
      const state = fixture(); state.jobType = "RIDE"; state.jobStatus = "ARRIVED"; state.actionFails = false;
      const { page, context } = await open("driver", theme, state);
      try {
        assert.equal(await page.getByRole("textbox", { name: "Delivery code", exact: true }).count(), 0);
        await page.screenshot({ path: new URL(`ride-completion-before-${theme}.png`, output).pathname, fullPage: true });
        await page.getByRole("button", { name: "End ride", exact: true }).click();
        await page.clock.fastForward(5100);
        await waitFor(() => state.jobStatus === "COMPLETED", "Ride did not complete with existing server action");
      } finally { await context.close(); }
    });
    await check("general-approved-expired-offer-disabled", theme, async () => {
      const state = fixture(); state.jobStatus = "NONE"; state.expired = true;
      const { page, context } = await open("driver", theme, state);
      try {
        await visible(page, "expiring");
        assert.equal(await page.getByRole("button", { name: "Accept", exact: true }).isEnabled(), false);
        assert.equal(await page.getByRole("button", { name: "Decline", exact: true }).isEnabled(), false);
      } finally { await context.close(); }
    });
    await check("general-pending-approval-fresh-offer-disabled", theme, async () => {
      const state = fixture(); state.jobStatus = "NONE"; state.approval = "PENDING";
      const { page, context } = await open("driver", theme, state);
      try {
        await visible(page, "Awaiting NOWWW approval");
        assert.equal(await page.getByRole("button", { name: "Accept", exact: true }).isEnabled(), false);
        assert.equal(await page.getByRole("switch", { name: "Online for jobs" }).isEnabled(), false);
      } finally { await context.close(); }
    });
  }
} finally {
  await browser.close();
  const report = { syntheticProviders: true, handsetVerified: false, realAuthGpsPushPaymentsVerified: false, complete: results.length === 20, cases: results };
  await writeFile(new URL("report.json", output), JSON.stringify(report, null, 2));
}
assert.equal(results.filter((result) => !result.passed).length, 0, "Native dashboard browser regression(s) failed");
assert.equal(results.length, 20);
console.log("20 synthetic RN-web dashboard journeys passed; handset/providers remain unverified.");
