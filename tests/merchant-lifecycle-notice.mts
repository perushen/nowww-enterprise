import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test" });
const { merchantLifecycleNotice } = await import("../lib/notifications");

// A store owner's alerts read "Booking app_canc… · CANCELLED": the raw state
// and a slice of an internal id. Found in the website sweep of /merchant.
test("a store hears what happened to its order in words, with its console's reference", () => {
  for (const event of ["ASSIGNED", "IN_PROGRESS", "ARRIVED", "COMPLETED", "CANCELLED"] as const) {
    const n = merchantLifecycleNotice(event, "e2e_pair_1791067719346");
    assert.ok(!/[A-Z]{2,}_?[A-Z]+/.test(n.title + n.body), `${event} shows a raw state: ${n.title} / ${n.body}`);
    assert.match(n.body, /^Ref 719346: /);
  }
});

test("the store's lifecycle notice uses those words", () => {
  const source = readFileSync(new URL("../lib/notifications.ts", import.meta.url), "utf8");
  assert.ok(source.includes("...merchantLifecycleNotice(opts.event, opts.bookingId)"));
  assert.ok(!source.includes("· ${opts.event}`"), "the raw event is still in the store's notice");
});
