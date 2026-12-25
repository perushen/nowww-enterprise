import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

/**
 * The app tells a customer where their order stands in the website's words,
 * and a tapped notification opens the same place the website's bell does.
 *
 * The app cannot import from outside mobile/, so it carries a copy of the
 * order wording and a restatement of the bell's rule. Both used to be missing:
 * the app's orders list said "PENDING", and a store update had no screen to
 * open at all.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the app uses the website's exact shared order wording and review gates", async () => {
  const web=await import("../lib/customer-order-status");
  const mobile=await import("../mobile/src/customer-order-status");
  assert.equal(mobile.customerOrderLine,web.customerOrderLine);
  assert.equal(mobile.canReviewCustomerPayment,web.canReviewCustomerPayment);
  assert.equal(mobile.canConfirmCollection,web.canConfirmCollection);
});

/** A function's body, without comments or whitespace, so wording about it may differ. */
function body(source: string, name: string) {
  const start = source.indexOf(`export function ${name}(`);
  assert.ok(start >= 0, `${name} is gone`);
  const open = source.indexOf("{", source.indexOf("): string", start));
  const end = source.indexOf("\n}\n", open);
  return source.slice(open, end)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
    .replace(/\s+/g, "");
}

test("the app picks a notification's destination by the website bell's own rule", () => {
  assert.equal(
    body(read("../mobile/src/notification-route.ts"), "notificationHref"),
    body(read("../components/site/notification-bell.tsx"), "notificationHref"),
    "notificationHref in mobile/src/notification-route.ts no longer matches the website's bell",
  );
});

test("a store update opens the customer's order for a customer and the console for the store", async () => {
  const { notificationRoute } = await import("../mobile/src/notification-route");
  // As /api/vendors/orders/ack writes it: the customer's link is /orders, with the booking beside it.
  const preparing = { type: "MERCHANT_ACCEPTED", data: { bookingId: "b1", href: "/orders", audience: "CUSTOMER" } };
  assert.deepEqual(notificationRoute(preparing, "USER"), { pathname: "/track", params: { id: "b1" } });
  assert.deepEqual(notificationRoute(preparing, "VENDOR"), { pathname: "/merchant" });
  // A late store, as lib/recovery.ts tells its owner.
  assert.deepEqual(notificationRoute({ type: "MERCHANT_OVERDUE", data: { bookingId: "b1", href: "/merchant" } }, "VENDOR"), { pathname: "/merchant" });
  // An operator's link has no screen in the app, and is not guessed at.
  assert.equal(notificationRoute({ type: "MERCHANT_OVERDUE", data: { bookingId: "b1", href: "/admin/operations" } }, "ADMIN"), null);
});

test("other notifications land where they belong", async () => {
  const { notificationRoute } = await import("../mobile/src/notification-route");
  assert.deepEqual(notificationRoute({ type: "ORDER_PAID", data: { bookingId: "b1", href: "/merchant" } }, "VENDOR"), { pathname: "/merchant" });
  assert.deepEqual(notificationRoute({ type: "JOB_REQUEST", data: { bookingId: "b1", href: "/driver" } }, "DRIVER"), { pathname: "/driver" });
  assert.deepEqual(notificationRoute({ type: "ASSIGNED", data: { bookingId: "b2", href: "/track/b2" } }, "USER"), { pathname: "/track", params: { id: "b2" } });
  assert.deepEqual(notificationRoute({ type: "CHAT_MESSAGE", data: { conversationId: "c1", bookingId: "b2", href: "/chat/c1" } }, "USER"), { pathname: "/chat", params: { id: "c1" } });
  assert.deepEqual(notificationRoute({ type: "SOMETHING", data: null }, "USER"), { pathname: "/orders" });
});

test("no screen offers to order from a pilot proposal or at an unconfirmed price", () => {
  const answer = read("../mobile/src/NoahAnswer.tsx");
  // One product priced on its own, or Noah's whole basket, only when it can be ordered.
  assert.match(answer, /!proposal\.picks\?\.length && orderable\(p\)/);
  assert.match(answer, /proposal\.picks\?\.length && picksOrderable/);
  // A priced basket the server marked as a proposal or indicative is never confirmed from here.
  assert.match(answer, /quote\.proposalOnly \|\| quote\.indicativePricing/);
  const plan = read("../mobile/src/MealPlanView.tsx");
  assert.match(plan, /!i\.indicative/, "a plan prices items whose price the store has not confirmed");
});

test("the app's account screen loads the profile from a route that reads its token", () => {
  const account = readFileSync(new URL("../mobile/app/account.tsx", import.meta.url), "utf8");
  // /api/auth/sync reads only a browser's cookies, so every app sign-in got
  // 401 there: no name, no role, and push registered as a customer's.
  assert.ok(!account.includes("/api/auth/sync"), "the app must not load its profile from the cookie-only sync route");
  assert.match(account, /whoAmI\(\)/);
  const me = readFileSync(new URL("../app/api/me/route.ts", import.meta.url), "utf8");
  assert.match(me, /resolveIdentity\(req\)/, "/api/me must resolve the bearer token the app sends");
});

test("the app writes dates the South African way, never the device default", () => {
  // A bare toLocaleString() follows the device or browser: an order placed on
  // 4 October showed as "10/4/2026", which reads as 10 April here.
  for (const dir of ["../mobile/app/", "../mobile/src/"]) {
    const url = new URL(dir, import.meta.url);
    for (const file of readdirSync(url).filter((f) => /\.tsx?$/.test(f))) {
      const source = readFileSync(new URL(file, url), "utf8");
      assert.ok(!/toLocale(Date|Time)?String\(\)/.test(source), `${dir}${file} formats a date in the device's locale`);
    }
  }
});
