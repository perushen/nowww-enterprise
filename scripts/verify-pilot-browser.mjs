import assert from "node:assert/strict";
import { base, launchFixtures, fixtureContext, json, checkThemeLayout, screenshot } from "./browser-fixtures.mjs";

// Actual production screens; isolated, stateful API fixtures. This exercises
// UI journeys, not live sign-in, routing, money, dispatch or physical handover.
const fixtures = await launchFixtures("pilot-browser");
const results = [];
const expectedChecks = process.env.PILOT_BROWSER_FLOW === "dashboard" ? 1 : process.env.PILOT_BROWSER_FLOW === "driver" ? 8 : process.env.PILOT_BROWSER_FLOW ? 4 : 17;
const place = { address: "Synthetic pickup location", lat: -30.2, lng: 30.8 };
const destination = { address: "Synthetic destination location", lat: -30.25, lng: 30.85 };
const api = (response, path) => new URL(response.url()).pathname === path && response.request().method() === "GET";

async function merchantFlow(width, theme) {
  const { context, page, errors } = await fixtureContext(fixtures.browser, width, theme, "VENDOR");
  const product = { id: "synthetic-rice", name: "Synthetic rice pack", price: 40, category: "Grocery", aisle: "Pantry", available: false, priceConfirmed: true };
  const order = { id: "synthetic-order", type: "GROCERY", total: 40, status: "PENDING", paymentStatus: "PAID", merchantStatus: "PENDING", fulfillment: "collection", createdAt: new Date().toISOString(), aiAgentLog: { items: [{ name: product.name, quantity: 1 }] } };
  let rejectSave = true, failStore = false, failNotifications = true;
  try {
    await page.route("**/api/notifications?*", route => failNotifications ? route.abort("failed") : json(route, { notifications: [{ id: "synthetic-paid-alert", title: "Synthetic order paid", body: "Synthetic collection order needs preparation", type: "ORDER_PAID", read: false, createdAt: new Date().toISOString() }] }));
    await page.route("**/api/vendors/me", route => json(route, failStore ? { error: "Synthetic store updates interrupted" } : {
      vendor: { id: "synthetic-store", businessName: "Synthetic pilot merchant", services: ["GROCERY"], approvalStatus: "APPROVED", products: [{ ...product }], user: { address: place } },
      recentDemand: [{ ...order }], metrics: { productCount: 1, weekDemand: 1, weekGmvPaid: 40 },
    }, failStore ? 503 : 200));
    await page.route("**/api/vendors/payouts", route => json(route, { balance: { owedCents: 0, unsettledCents: 0, inFlightCents: 0, readyCents: 0, paidCents: 0, currency: "zar" }, recent: [] }));
    await page.route("**/api/vendors/products", route => {
      const body = route.request().postDataJSON();
      if (rejectSave) return json(route, { error: "Synthetic save was rejected" }, 503);
      Object.assign(product, body);
      return json(route, { product: { ...product } });
    });
    await page.route("**/api/vendors/orders/ack", route => {
      const body = route.request().postDataJSON();
      assert.equal(body.bookingId, order.id);
      order.merchantStatus = body.action === "ready" ? "READY" : "PREPARING";
      return json(route, { ok: true });
    });
    await page.goto(new URL("/merchant", base).href);
    await page.getByRole("button", { name: "Accept & prepare", exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Retry updates" }).waitFor();
    failNotifications = false;
    await page.getByRole("button", { name: "Retry updates" }).click();
    await page.getByText("Dashboard up to date. Checking for updates automatically.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Product name", { exact: true }).fill("Synthetic corrected rice pack");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await page.getByText("Synthetic save was rejected", { exact: true }).waitFor();
    await page.waitForResponse(response => api(response, "/api/vendors/me"));
    // Let all settled reads and React paint before checking that polling did
    // not erase a failed mutation. Two animation frames, not a timing guess.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByText("Synthetic save was rejected", { exact: true }).count(), 1, "Polling must retain a failed save until the merchant retries");
    assert.equal(await page.getByLabel("Product name", { exact: true }).inputValue(), "Synthetic corrected rice pack");
    rejectSave = false;
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await page.getByText("Product saved. Hidden products are not offered to customers.").waitFor();
    await page.getByRole("button", { name: "Show", exact: true }).click();
    await page.getByRole("button", { name: "Hide", exact: true }).waitFor();
    assert.equal(product.available, true);
    await page.getByRole("button", { name: "Accept & prepare", exact: true }).first().click();
    await page.getByRole("button", { name: "Ready for pickup", exact: true }).click();
    await page.getByText("Ready for collection", { exact: true }).waitFor();
    assert.equal(order.merchantStatus, "READY");
    failStore = true;
    await page.getByText("Synthetic store updates interrupted", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Retry updates" }).count(), 1);
    assert.equal(await page.getByText("Ready for collection", { exact: true }).count(), 1, "Last received orders remain visible during an outage");
    failStore = false;
    await page.getByRole("button", { name: "Retry updates" }).click();
    await page.getByText("Dashboard up to date. Checking for updates automatically.", { exact: true }).waitFor();
    await checkThemeLayout(page, theme);
    await screenshot(page, `${fixtures.output}/merchant-${width}-${theme}.png`);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

async function driverFlow(width, theme, type) {
  const { context, page, errors } = await fixtureContext(fixtures.browser, width, theme, "DRIVER");
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: place.lat, longitude: place.lng, accuracy: 10 });
  let status = "OFFLINE", approved = false, failJobs = false, rejectAccept = true;
  const statusUpdates = [];
  const job = { id: "synthetic-trip", type, status: "PENDING", paymentStatus: "PAID", total: 50, pickup: place, dropoff: destination, earnCents: 4000, tripKm: 5, dropoffArea: "Synthetic destination area", claimable: true };
  const jobs = [job];
  const bookings = [];
  const earnings = { today: { trips: 0, gross: 0, net: 0 }, week: { trips: 0, gross: 0, net: 0 }, allTime: { trips: 0, gross: 0, net: 0 }, keepRate: .8 };
  try {
    await page.route("**/api/drivers/me", route => {
      if (route.request().method() === "PATCH") {
        const body = route.request().postDataJSON();
        if (body.status) { assert.ok(approved); statusUpdates.push({ owner: route.request().headers()["x-nowww-user-id"], status: body.status }); status = body.status; }
        return json(route, { ok: true });
      }
      return json(route, { driver: { id: "synthetic-driver", vehicle: "Synthetic vehicle", status, approvalStatus: approved ? "APPROVED" : "PENDING", bookings: bookings.map(j => ({ ...j })) }, dispatch: { visible: status === "ONLINE", reason: status === "BUSY" ? "on_job" : status === "ONLINE" ? "available" : "offline", message: "Synthetic dispatch status" } });
    });
    await page.route("**/api/drivers/earnings", route => json(route, { earnings }));
    await page.route("**/api/drivers/jobs", route => {
      if (route.request().method() === "GET") return json(route, failJobs ? { error: "Synthetic nearby requests interrupted" } : { jobs: jobs.map(j => ({ ...j })) }, failJobs ? 503 : 200);
      const body = route.request().postDataJSON();
      assert.equal(body.bookingId, job.id);
      if (body.action === "accept") {
        if (rejectAccept) return json(route, { error: "Synthetic offer is no longer available" }, 409);
        assert.ok(approved && status === "ONLINE");
        jobs.length = 0; job.status = "ASSIGNED"; bookings.push(job); status = "BUSY";
      } else if (body.action === "start") {
        if (body.otp !== "123456") return json(route, { error: "Synthetic pickup code does not match" }, 400);
        job.status = "IN_PROGRESS"; job.pickupVerified = true; if (type === "RIDE") job.otpVerified = true;
      } else if (body.action === "arrive") job.status = "ARRIVED";
      else if (body.action === "complete") {
        if (type !== "RIDE") assert.equal(body.otp, "654321");
        job.status = "COMPLETED"; bookings.length = 0; status = "ONLINE";
        earnings.today = { trips: 1, gross: 50, net: 40 };
      }
      return json(route, { ok: true });
    });
    await page.goto(new URL("/driver", base).href);
    await page.getByText(/Application submitted — awaiting NOWWW approval/).waitFor();
    assert.equal(await page.getByRole("button", { name: "Go online", exact: true }).isDisabled(), true);
    approved = true;
    await page.waitForResponse(response => api(response, "/api/drivers/me"));
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].find(b => b.textContent === "Go online")?.disabled);
    await page.getByRole("button", { name: "Go online", exact: true }).click();
    await page.getByRole("button", { name: "Accept", exact: true }).click();
    await page.getByText("Synthetic offer is no longer available", { exact: true }).waitFor();
    await page.waitForResponse(response => api(response, "/api/drivers/jobs"));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByText("Synthetic offer is no longer available", { exact: true }).count(), 1, "Job action errors survive background polling");
    rejectAccept = false;
    await page.getByRole("button", { name: "Accept", exact: true }).click();
    await page.getByRole("button", { name: "Verify pickup & start", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Verify pickup & start", exact: true }).isDisabled(), true);
    await page.getByLabel("Handover code").fill("000000");
    await page.getByRole("button", { name: "Verify pickup & start", exact: true }).click();
    await page.getByText("Synthetic pickup code does not match", { exact: true }).waitFor();
    await page.getByLabel("Handover code").fill("123456");
    await page.getByRole("button", { name: "Verify pickup & start", exact: true }).click();
    await page.getByRole("button", { name: "I'm outside", exact: true }).click();
    if (type !== "RIDE") await page.getByLabel("Handover code").fill("654321");
    else assert.equal(await page.getByLabel("Handover code").count(), 0, "A ride ends without asking for a parcel delivery code");
    await page.getByRole("button", { name: type === "RIDE" ? "Complete ride" : "Verify delivery & complete", exact: true }).click();
    await page.getByText("1 trip", { exact: true }).waitFor();
    assert.equal(status, "ONLINE"); assert.equal(bookings.length, 0);
    failJobs = true;
    await page.getByText("Synthetic nearby requests interrupted", { exact: true }).waitFor();
    failJobs = false;
    await page.getByRole("button", { name: "Retry updates" }).click();
    await page.getByText("Dashboard up to date. Checking for updates automatically.", { exact: true }).waitFor();
    await checkThemeLayout(page, theme);
    await screenshot(page, `${fixtures.output}/driver-${type.toLowerCase()}-${width}-${theme}.png`);
    // A delayed device fix must not use the next signed-in account's identity.
    await page.getByRole("button", { name: "Go offline", exact: true }).click();
    await page.getByText("You are offline. Go online to receive ride and delivery requests.", { exact: true }).waitFor();
    await page.evaluate(() => {
      navigator.geolocation.getCurrentPosition = success => {
        window.releaseSyntheticPosition = () => success({ coords: { latitude: -30.2, longitude: 30.8, accuracy: 10 } });
      };
    });
    const previousUpdates = statusUpdates.length;
    await page.getByRole("button", { name: "Go online", exact: true }).click();
    await page.waitForFunction(() => typeof window.releaseSyntheticPosition === "function");
    await page.getByRole("link", { name: "All portals", exact: true }).click();
    await page.route("**/api/auth/config", route => json(route, { configured: true, emailEnabled: true, providers: [] }));
    await page.route("**/api/auth/email", route => json(route, { destination: "/auth/complete" }));
    await page.route("**/api/auth/sync", route => json(route, { user: { id: "synthetic-second-driver", role: "DRIVER", name: "Synthetic second Admiral", email: "second@example.test", phone: "+27710000000" }, onboarded: true }));
    await page.getByRole("link", { name: "Sign in", exact: true }).last().click();
    await page.getByRole("button", { name: "Password", exact: true }).click();
    await page.getByLabel("Email address", { exact: true }).fill("second@example.test");
    await page.getByLabel("Password", { exact: true }).fill("synthetic-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL("**/driver");
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("nowww-session-v2")).state.userId === "synthetic-second-driver");
    await page.evaluate(async () => {
      window.releaseSyntheticPosition();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      navigator.geolocation.getCurrentPosition = success => success({ coords: { latitude: -30.2, longitude: 30.8, accuracy: 10 } });
    });
    assert.equal(statusUpdates.length, previousUpdates, "The old account's delayed location does not change availability after sign-in");
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].find(b => b.textContent === "Go online")?.disabled);
    await page.getByRole("button", { name: "Go online", exact: true }).click();
    await page.getByText("Synthetic vehicle · Online", { exact: true }).waitFor();
    assert.deepEqual(statusUpdates.slice(previousUpdates), [{ owner: "synthetic-second-driver", status: "ONLINE" }], "The new account can still change its own availability");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

async function rideFlow(width, theme) {
  const { context, page, errors } = await fixtureContext(fixtures.browser, width, theme, "USER");
  await context.addInitScript(({ from, to }) => {
    sessionStorage.setItem("nowww-route-RIDE", JSON.stringify({ from, to, product: "go", savedAt: Date.now() }));
  }, { from: place, to: destination });
  let slow = false, releaseQuote, quoteSettled, pendingConfirm, releaseConfirm, checkoutCalls = 0, confirmCalls = 0, product;
  let refreshedFare = false;
  const confirmedTokens = [], checkoutBookingIds = [];
  const quoteRelease = new Promise(resolve => { releaseQuote = resolve; });
  const quoteFinished = new Promise(resolve => { quoteSettled = resolve; });
  const confirmRelease = new Promise(resolve => { releaseConfirm = resolve; });
  try {
    await page.route("**/api/transport/quote", async route => {
      const body = route.request().postDataJSON(); product = body.productId;
      const delayed = slow;
      if (delayed) await quoteRelease;
      const quote = { kind: "transport", id: refreshedFare ? "synthetic-refreshed-quote" : "synthetic-quote", userId: "synthetic-browser-user", expiresAt: Date.now() + 600000, service: "RIDE", productId: body.productId, pickup: body.pickup, dropoff: body.dropoff, route: { distanceKm: refreshedFare ? 6 : 5, durationMin: 10, geometry: { type: "LineString", coordinates: [[place.lng, place.lat], [destination.lng, destination.lat]] } }, totalCents: refreshedFare ? 7000 : 5000, testMode: true, availableDrivers: 1 };
      try { await json(route, { quote, token: refreshedFare ? "synthetic-refreshed-token" : "synthetic-not-a-real-signed-token", options: [{ productId: "go", totalCents: 5000 }, { productId: "comfort", totalCents: refreshedFare ? 7000 : 6500 }] }); }
      finally { if (delayed) quoteSettled(); }
    });
    await page.route("**/api/transport/confirm", async route => {
      confirmCalls++;
      pendingConfirm = true;
      assert.equal(route.request().postDataJSON().confirmed, true);
      const token = route.request().postDataJSON().token;
      confirmedTokens.push(token);
      await confirmRelease;
      await json(route, { bookingId: token === "synthetic-refreshed-token" ? "synthetic-refreshed-trip-request" : "synthetic-trip-request", paymentStatus: "UNPAID" });
    });
    await page.route("**/api/checkout", route => { checkoutCalls++; checkoutBookingIds.push(route.request().postDataJSON().bookingId); return json(route, { error: "Synthetic checkout unavailable; no money was collected" }, 503); });
    const isQuoteRequest = r => new URL(r.url()).pathname === "/api/transport/quote" && r.method() === "POST";
    // Signed-in riders automatically receive an estimate for restored addresses.
    // Complete the initial estimate before arming the deliberately slow request.
    await Promise.all([page.waitForRequest(isQuoteRequest), page.goto(new URL("/ride", base).href)]);
    await page.getByRole("heading", { name: /Test fare/ }).waitFor();
    await page.waitForFunction(() => document.querySelector('input[placeholder="Choose a pickup address"]')?.value === "Synthetic pickup location");
    // A rider edits the pickup while the device is still locating. Serve any
    // reverse lookup locally and release the late fix before testing another fare.
    await page.evaluate(() => {
      navigator.geolocation.getCurrentPosition = resolve => {
        window.releasePickupFix = () => resolve({
          coords: { latitude: -30.2, longitude: 30.8, accuracy: 10 },
        });
      };
      const fetch = window.fetch.bind(window);
      window.fetch = (...args) => String(args[0]).includes("/30.8,-30.2.json")
        ? Promise.resolve(Response.json({ features: [{ place_name: "Synthetic late pickup" }] }))
        : fetch(...args);
    });
    const pickup = page.getByRole("combobox", { name: "Pickup", exact: true });
    await page.getByRole("button", { name: "Use my location", exact: true }).click();
    await page.waitForFunction(() => typeof window.releasePickupFix === "function");
    await pickup.fill("Manually edited pickup");
    await page.evaluate(async () => {
      window.releasePickupFix();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await pickup.inputValue(), "Manually edited pickup");
    assert.equal(await page.getByRole("button", { name: "Get route & fare", exact: true }).isDisabled(), true);
    slow = true;
    await Promise.all([page.waitForRequest(isQuoteRequest), page.reload()]);
    // A route edit while the provider is slow invalidates both signed review
    // and comparison prices. The old response cannot reintroduce either.
    await page.getByRole("combobox", { name: "Destination", exact: true }).fill("Synthetic changed destination");
    slow = false; releaseQuote();
    await quoteFinished;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByRole("heading", { name: /Test fare/ }).count(), 0);
    assert.equal(await page.locator(".ride-option-fare").count(), 0, "A stale route must not restore comparison prices");
    await Promise.all([page.waitForRequest(isQuoteRequest), page.reload()]);
    await page.getByRole("heading", { name: /Test fare/ }).waitFor();
    const confirm = page.getByRole("button", { name: "Confirm & continue to payment", exact: true });
    assert.equal(await confirm.isDisabled(), true);
    await page.getByRole("button", { name: /^nowww Comfort/ }).click();
    assert.equal(await page.getByRole("heading", { name: /Test fare/ }).count(), 0);
    await page.getByRole("button", { name: /Get fare for nowww Comfort/ }).click();
    await page.getByRole("heading", { name: /Test fare/ }).waitFor();
    assert.equal(product, "comfort");
    await page.getByRole("checkbox", { name: /I approve this route and fare/ }).check();
    await Promise.all([page.waitForRequest(r => new URL(r.url()).pathname === "/api/transport/confirm"), confirm.click()]);
    assert.ok(pendingConfirm);
    assert.equal(await page.getByRole("combobox", { name: "Destination", exact: true }).isDisabled(), true, "Route cannot change while creating the approved request");
    releaseConfirm();
    await page.getByText("Synthetic checkout unavailable; no money was collected", { exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: "View your request and payment status" }).getAttribute("href"), "/track/synthetic-trip-request");
    await page.getByRole("button", { name: "Retry payment", exact: true }).click();
    await page.getByText("Synthetic checkout unavailable; no money was collected", { exact: true }).waitFor();
    assert.equal(checkoutCalls, 2, "Retry keeps the same request and retries checkout");
    assert.equal(confirmCalls, 1, "Retry does not create another request");
    assert.deepEqual(checkoutBookingIds, ["synthetic-trip-request", "synthetic-trip-request"]);
    // A new quote can have a changed road distance and fare. Its review must
    // not retry payment against the booking created by the previous quote.
    refreshedFare = true;
    await page.getByRole("button", { name: "Refresh fare", exact: true }).click();
    await page.getByRole("heading", { name: "Test fare R 70.00", exact: true }).waitFor();
    assert.equal(await confirm.isDisabled(), true, "A refreshed fare needs fresh approval");
    assert.equal(await page.getByRole("link", { name: "View your request and payment status" }).count(), 0);
    await page.getByRole("checkbox", { name: /I approve this route and fare/ }).check();
    await confirm.click();
    await page.getByText("Synthetic checkout unavailable; no money was collected", { exact: true }).waitFor();
    assert.equal(confirmCalls, 2, "The refreshed quote creates its own request");
    assert.deepEqual(confirmedTokens, ["synthetic-not-a-real-signed-token", "synthetic-refreshed-token"]);
    assert.deepEqual(checkoutBookingIds, ["synthetic-trip-request", "synthetic-trip-request", "synthetic-refreshed-trip-request"]);
    assert.equal(await page.getByRole("link", { name: "View your request and payment status" }).getAttribute("href"), "/track/synthetic-refreshed-trip-request");
    await checkThemeLayout(page, theme);
    await screenshot(page, `${fixtures.output}/ride-${width}-${theme}.png`);
    if (width === 390) await trackArrivalRegression(page, theme);
    assert.deepEqual(errors, []);
  } finally { releaseQuote(); releaseConfirm(); await context.close(); }
}

// Use a separate paid fixture: the failed checkout earlier did not create
// this order. The same tracker must clear its live callout after handover.
async function trackArrivalRegression(page, theme) {
  const id = "synthetic-arrival-regression";
  const alert = page.getByText("Admiral is outside", { exact: true });
  let state = "IN_PROGRESS";
  await page.route("**/api/bookings/" + id, route => json(route, { booking: {
    id, type: "GROCERY", status: state, paymentStatus: "PAID", fulfillment: "delivery",
    total: 50, createdAt: new Date().toISOString(), pickup: place, dropoff: destination,
  } }));
  await page.goto(new URL("/track/" + id, base).href);
  await page.getByText("Your order is on its way.", { exact: true }).waitFor();
  assert.equal(await alert.count(), 0);
  state = "ARRIVED";
  await alert.waitFor();
  await page.getByRole("status").filter({ hasText: "Admiral is outside" }).waitFor();
  const contrast = await page.getByText(/Your Admiral marked arrival/).evaluate(element => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const layers = [];
    for (let node = element; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor);
    const paint = color => { context.fillStyle = color; context.fillRect(0, 0, 1, 1); };
    const brightness = () => {
      const channels = Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3), n => n / 255);
      return channels.map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
        .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
    };
    paint("#fff");
    for (const background of layers) paint(background);
    const background = brightness();
    paint(getComputedStyle(element).color);
    const foreground = brightness();
    return (Math.max(background, foreground) + .05) / (Math.min(background, foreground) + .05);
  });
  assert.ok(contrast >= 4.5, "Arrival instructions need 4.5:1 contrast in " + theme + " (got " + contrast.toFixed(2) + ")");
  await screenshot(page, fixtures.output + "/track-live-arrival-390-" + theme + ".png");
  state = "COMPLETED";
  await page.getByText("Your order is complete.", { exact: true }).waitFor();
  assert.equal(await alert.count(), 0, "Completed orders must not show a live arrival instruction");
  await screenshot(page, fixtures.output + "/track-delivered-390-" + theme + ".png");
}

async function dashboardRace() {
  const { context, page, errors } = await fixtureContext(fixtures.browser, 390, "light", "VENDOR");
  let reads = 0, releaseRead, releaseSave, receiveSecondRead;
  const heldRead = new Promise(resolve => { releaseRead = resolve; });
  const heldSave = new Promise(resolve => { releaseSave = resolve; });
  const secondRead = new Promise(resolve => { receiveSecondRead = resolve; });
  const product = { id: "synthetic-race-product", name: "Synthetic old product", price: 40, category: "Grocery", available: false, priceConfirmed: true };
  const snapshot = () => ({ vendor: { id: "synthetic-race-store", businessName: "Synthetic race fixture", services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: true, products: [{ ...product }] }, recentDemand: [] });
  try {
    await page.route("**/api/vendors/me", async route => {
      reads++;
      const data = snapshot();
      if (reads === 2) { receiveSecondRead(); await heldRead; }
      await json(route, data);
    });
    await page.route("**/api/vendors/products", async route => {
      const body = route.request().postDataJSON();
      await heldSave;
      Object.assign(product, body);
      await json(route, { product });
    });
    await page.goto(new URL("/merchant", base).href);
    await page.getByRole("button", { name: "Edit", exact: true }).waitFor();
    await page.waitForRequest(r => new URL(r.url()).pathname === "/api/vendors/me" && r.method() === "GET");
    await secondRead;
    assert.equal(reads, 2);
    // Hold a read beyond the next 4-second tick to prove the poll does not
    // overlap. The 15-second timeout remains longer than this deliberate delay.
    await page.waitForTimeout(4500);
    assert.equal(reads, 2, "A slow poll must not start another poll");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Product name", { exact: true }).fill("Synthetic freshly saved product");
    await Promise.all([page.waitForRequest(r => new URL(r.url()).pathname === "/api/vendors/products"), page.getByRole("button", { name: "Save changes", exact: true }).click()]);
    assert.equal(await page.getByLabel("Product name", { exact: true }).isDisabled(), true, "An in-flight save must not discard new unsaved input");
    releaseSave();
    await page.getByText("Synthetic freshly saved product", { exact: true }).waitFor();
    assert.equal(reads, 3, "An action refresh supersedes the pending poll");
    releaseRead();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByText("Synthetic old product", { exact: true }).count(), 0, "A superseded read must not overwrite the successful save");
    assert.deepEqual(errors, []);
  } finally { releaseRead(); releaseSave(); await context.close(); }
}

try {
  for (const width of [390, 1360]) for (const theme of ["light", "dark"]) for (const [name, flow] of [["merchant", merchantFlow], ["driver-ride", (w, t) => driverFlow(w, t, "RIDE")], ["driver-delivery", (w, t) => driverFlow(w, t, "DELIVERY")], ["ride", rideFlow]]) {
    if (process.env.PILOT_BROWSER_FLOW && !name.startsWith(process.env.PILOT_BROWSER_FLOW)) continue;
    await flow(width, theme);
    results.push({ flow: name, width, theme, passed: true });
    console.log(`PASS ${name} ${width}px ${theme}: synthetic journey and failure recovery`);
  }
  if (!process.env.PILOT_BROWSER_FLOW || process.env.PILOT_BROWSER_FLOW === "dashboard") {
    await dashboardRace();
    results.push({ flow: "dashboard-poll-race", width: 390, theme: "light", passed: true });
    console.log("PASS dashboard poll race: no overlap, pending editor locked, successful action supersedes old read");
  }
} finally { await fixtures.browser.close(); fixtures.report(results, expectedChecks); }
assert.equal(results.length, expectedChecks);
