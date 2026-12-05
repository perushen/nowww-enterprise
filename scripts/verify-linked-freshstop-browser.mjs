import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { base, fixtureContext, json, launchFixtures, screenshot } from "./browser-fixtures.mjs";

// Scope: real Next.js browser routes, local API fixtures, one synthetic booking.
// Browsing the proposal must not issue a booking. The separate seeded delivery
// models the post-payment handover after hypothetical activation.
const vendorId = "vendor_freshstop_umkomaas";
const bookingId = "synthetic-freshstop-delivery-001";
const pickupCode = "173642";
const deliveryCode = "628153";
const pickup = { address: "Synthetic FreshStop pickup", lat: -30.2, lng: 30.8 };
const dropoff = { address: "Synthetic delivery location", lat: -30.25, lng: 30.85 };
const catalog = JSON.parse(readFileSync(new URL("./fixtures/storefront-opening-products.json", import.meta.url), "utf8"))[vendorId];
const storefront = { id: vendorId, businessName: "FreshStop", logoUrl: "/logos/freshstop-tile.svg", logoOnDark: true, services: ["GROCERY"], proposalOnly: true, products: catalog, productCount: catalog.length };

const fixtures = await launchFixtures("linked-freshstop-browser");
const results = [];
const contexts = [];
const actions = [];
const order = { id: bookingId, vendorId, type: "GROCERY", status: "PENDING", merchantStatus: "PENDING", paymentStatus: "PAID", fulfillment: "delivery", createdAt: new Date().toISOString(), total: 50 };
const general = { id: "synthetic-freshstop-general", vehicle: "Synthetic delivery vehicle", status: "OFFLINE", approvalStatus: "APPROVED" };
const earnings = { today: { trips: 0, gross: 0, net: 0 }, week: { trips: 0, gross: 0, net: 0 }, allTime: { trips: 0, gross: 0, net: 0 }, keepRate: .8 };
let seeded = false, dispatchReady = false, assigned = false, pickupVerified = false, checkoutCalls = 0;
let disabledRehearsalReads = 0;

async function role(who) {
  const fixture = await fixtureContext(fixtures.browser, 390, "light", who);
  contexts.push(fixture);
  await fixture.page.route("**/api/checkout**", route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    // The merchant and General dashboards may check whether their optional
    // cash rehearsal panel is enabled. No checkout or money movement is allowed.
    if (who !== "USER" && request.method() === "GET" && path === "/api/checkout/cash/workflow") {
      assertActor(route, who);
      disabledRehearsalReads++;
      return json(route, { error: "Cash rehearsal disabled for this fixture" }, 404);
    }
    checkoutCalls++;
    return json(route, { error: "No checkout in the linked portal fixture" }, 503);
  });
  return fixture.page;
}

function assertActor(route, role) {
  assert.equal(route.request().headers()["x-nowww-user-id"], "synthetic-browser-" + role.toLowerCase());
}

function arrivedResponse(page, pathname) {
  return page.waitForResponse(r => new URL(r.url()).pathname === pathname && r.request().method() === "GET");
}

try {
  const customer = await role("USER");
  await customer.route("**/api/vendors/catalog?*", route => json(route, { merchants: [storefront] }));
  await customer.route("**/api/bookings/" + bookingId, route => {
    assert.equal(route.request().method(), "GET");
    assertActor(route, "USER");
    return json(route, seeded ? { booking: {
      ...order, pickup, dropoff, vendor: { businessName: "Synthetic FreshStop merchant" },
      otpCode: order.status !== "COMPLETED" ? deliveryCode : null,
      otpVerified: order.status === "COMPLETED",
      driver: assigned ? { vehicle: general.vehicle, user: { name: "Synthetic General" } } : null,
    } } : { error: "No synthetic booking seeded" }, seeded ? 200 : 404);
  });
  await customer.goto(new URL("/merchants/" + vendorId, base).href);
  await customer.getByRole("heading", { name: "FreshStop", exact: true }).waitFor();
  assert.equal(await customer.locator(".sf-card").count(), catalog.length);
  assert.equal(await customer.getByRole("button", { name: /Add .* to basket/ }).count(), 0);
  assert.equal(checkoutCalls, 0);
  assert.deepEqual(actions, []);
  await screenshot(customer, fixtures.output + "/01-proposal-browse-only.png");

  // Explicit cut: this does not create a booking from the proposal.
  seeded = true;
  await customer.goto(new URL("/track/" + bookingId, base).href);
  await customer.getByRole("heading", { name: "Your order", exact: true }).waitFor();
  await customer.getByText("Awaiting merchant acceptance", { exact: true }).waitFor();
  await customer.getByText(deliveryCode, { exact: true }).waitFor();
  assert.equal(await customer.getByText(pickupCode, { exact: false }).count(), 0);

  const merchant = await role("VENDOR");
  await merchant.route("**/api/vendors/me", route => {
    assert.equal(route.request().method(), "GET");
    assertActor(route, "VENDOR");
    return json(route, {
      vendor: { ...storefront, businessName: "Synthetic FreshStop merchant", proposalOnly: false, approvalStatus: "APPROVED", products: [], user: { address: pickup } },
      recentDemand: [{ ...order, pickupCode: !pickupVerified && order.status !== "COMPLETED" ? pickupCode : null, aiAgentLog: { items: [{ name: "Synthetic rice pack", quantity: 1 }] } }],
      metrics: { productCount: 0, weekDemand: 1, weekGmvPaid: order.total },
    });
  });
  await merchant.route("**/api/vendors/payouts", route => json(route, { balance: { owedCents: 0, unsettledCents: 0, inFlightCents: 0, readyCents: 0, paidCents: 0, currency: "zar" }, recent: [] }));
  await merchant.route("**/api/vendors/orders/ack", route => {
    assertActor(route, "VENDOR");
    const { bookingId: id, action } = route.request().postDataJSON();
    assert.equal(id, bookingId);
    assert.equal(order.merchantStatus, action === "ready" ? "PREPARING" : "PENDING");
    assert.ok(action === "prepare" || action === "ready");
    order.merchantStatus = action === "ready" ? "READY" : "PREPARING";
    dispatchReady = action === "ready";
    actions.push(["merchant", action, id]);
    return json(route, { ok: true });
  });
  await merchant.goto(new URL("/merchant", base).href);
  const acceptOrder = merchant.getByRole("button", { name: "Accept & prepare", exact: true }).first();
  await acceptOrder.waitFor();
  await merchant.getByText(/Ref RY-001/).waitFor();

  const driver = await role("DRIVER");
  const driverContext = driver.context();
  await driverContext.grantPermissions(["geolocation"]);
  await driverContext.setGeolocation({ latitude: pickup.lat, longitude: pickup.lng, accuracy: 10 });
  const driverTrip = () => ({ id: bookingId, type: order.type, status: order.status, paymentStatus: order.paymentStatus, total: order.total, pickup, ...(assigned ? { dropoff } : {}), earnCents: 4000, tripKm: 5, dropoffArea: "Synthetic delivery area", claimable: true });
  await driver.route("**/api/drivers/me", route => {
    assertActor(route, "DRIVER");
    if (route.request().method() === "PATCH") {
      const data = route.request().postDataJSON();
      if (data.status) {
        assert.equal(data.status, "ONLINE");
        general.status = "ONLINE";
      }
      return json(route, { ok: true });
    }
    return json(route, {
      driver: { ...general, bookings: assigned && order.status !== "COMPLETED" ? [driverTrip()] : [] },
      dispatch: { visible: general.status === "ONLINE", reason: general.status === "BUSY" ? "on_job" : general.status === "ONLINE" ? "available" : "offline", message: "Synthetic dispatch only" },
    });
  });
  await driver.route("**/api/drivers/earnings", route => json(route, { earnings }));
  await driver.route("**/api/drivers/jobs", route => {
    assertActor(route, "DRIVER");
    if (route.request().method() === "GET") {
      return json(route, { jobs: seeded && dispatchReady && !assigned && general.status === "ONLINE" ? [driverTrip()] : [] });
    }
    const { bookingId: id, action, otp } = route.request().postDataJSON();
    assert.equal(id, bookingId);
    if (action === "accept") {
      assert.ok(dispatchReady && !assigned && general.status === "ONLINE");
      assigned = true;
      general.status = "BUSY";
      order.status = "ASSIGNED";
    } else if (action === "start") {
      assert.equal(order.status, "ASSIGNED");
      if (otp !== pickupCode) return json(route, { error: "Synthetic pickup code does not match" }, 400);
      pickupVerified = true;
      order.status = "IN_PROGRESS";
    } else if (action === "arrive") {
      assert.equal(order.status, "IN_PROGRESS");
      order.status = "ARRIVED";
    } else if (action === "complete") {
      assert.equal(order.status, "ARRIVED");
      assert.equal(otp, deliveryCode);
      order.status = "COMPLETED";
      general.status = "ONLINE";
      earnings.today = { trips: 1, gross: 50, net: 40 };
    } else {
      assert.fail("Unexpected synthetic job action: " + action);
    }
    actions.push(["general", action, id]);
    return json(route, { ok: true });
  });
  await driver.goto(new URL("/driver", base).href);
  await driver.getByRole("button", { name: "Go online", exact: true }).click();
  const claim = driver.getByRole("button", { name: "Accept", exact: true });
  await driver.getByText("No open jobs. Customers booking rides and deliveries appear here.", { exact: true }).waitFor();
  assert.equal(await claim.count(), 0, "Paid but unprepared order must not show as claimable in the fixture");

  await acceptOrder.click();
  const ready = merchant.getByRole("button", { name: "Ready for pickup", exact: true });
  await ready.waitFor();
  await customer.getByText("Preparing your order", { exact: true }).waitFor();
  await arrivedResponse(driver, "/api/drivers/jobs");
  assert.equal(await claim.count(), 0, "Preparing must not show as dispatchable");
  await ready.click();
  await merchant.getByText(new RegExp("Pickup code: " + pickupCode)).waitFor();
  assert.equal(await merchant.getByText(deliveryCode, { exact: false }).count(), 0);
  await customer.getByText("Ready for the General to collect", { exact: true }).waitFor();
  await merchant.screenshot({ path: fixtures.output + "/02-merchant-ready.png", fullPage: true, mask: [merchant.getByText(new RegExp("Pickup code: " + pickupCode))] });

  await claim.click();
  const start = driver.getByRole("button", { name: "Verify pickup & start", exact: true });
  await start.waitFor();
  assert.equal(await driver.getByText(pickupCode, { exact: false }).count(), 0);
  assert.equal(await driver.getByText(deliveryCode, { exact: false }).count(), 0);
  assert.equal(await start.isDisabled(), true);
  const code = driver.getByRole("textbox", { name: "Handover code" });
  await code.fill(deliveryCode);
  await start.click();
  await driver.getByText("Synthetic pickup code does not match", { exact: true }).waitFor();
  await code.fill(pickupCode);
  await start.click();
  const arrive = driver.getByRole("button", { name: "I'm outside", exact: true });
  await arrive.waitFor();
  await merchant.getByText(new RegExp("Pickup code: " + pickupCode)).waitFor({ state: "hidden" });
  await arrive.click();
  await customer.getByText(/Your General marked arrival/).waitFor();
  await screenshot(driver, fixtures.output + "/03-general-arrived.png");
  const complete = driver.getByRole("button", { name: "Verify delivery & complete", exact: true });
  await complete.waitFor();
  await code.fill(deliveryCode);
  await complete.click();

  await customer.getByRole("link", { name: "See your rewards" }).waitFor();
  assert.equal(await customer.getByText(deliveryCode, { exact: true }).count(), 0);
  await screenshot(customer, fixtures.output + "/04-customer-complete.png");
  assert.equal(checkoutCalls, 0);
  assert.deepEqual(actions, [["merchant", "prepare", bookingId], ["merchant", "ready", bookingId], ["general", "accept", bookingId], ["general", "start", bookingId], ["general", "arrive", bookingId], ["general", "complete", bookingId]]);
  for (const c of contexts) assert.deepEqual(c.errors, []);
  results.push({ flow: "linked-post-payment-freshstop-delivery", passed: true, proposalOrderingDisabled: true, seedWasNotCheckout: true, sharedSyntheticBooking: bookingId, roleScopedFixtureCodes: true, checkoutRequests: checkoutCalls, disabledRehearsalReads, actions: actions.map(a => a.slice(0, 2)) });
  console.log("PASS: proposal browse-only; one separately seeded delivery tracked across customer, merchant and General");
} finally {
  await Promise.all(contexts.map(c => c.context.close()));
  await fixtures.browser.close();
  fixtures.report(results, 1);
}
