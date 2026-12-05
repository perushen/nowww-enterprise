import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Operators can cancel (and refund) any order that is not finished, from the
 * operator desk, with a reason: before this an order stuck after pickup had no
 * way out (payments and dispatch review, F7). The route behaviour is covered in
 * tests/cancel-after-prepared.mts; this holds the desk to offering it.
 */
const page = readFileSync(new URL("../app/admin/operations/page.tsx", import.meta.url), "utf8");
const control = readFileSync(new URL("../components/admin/cancel-order.tsx", import.meta.url), "utf8");

test("every stuck-order list on the desk offers Cancel & refund", () => {
  const uses = page.match(/<CancelOrder bookingId=\{(trip|row)\.id\}/g) ?? [];
  assert.ok(uses.length >= 5, `found ${uses.length}: active trips, waiting on a store, waiting for a General, preparing, ready to collect`);
});

test("the control asks for a reason and uses the one cancel route", () => {
  assert.match(control, /\/api\/bookings\/\$\{encodeURIComponent\(bookingId\)\}\/cancel/);
  assert.match(control, /reason\.trim\(\)\.length < 3/);
  assert.match(control, /<label htmlFor=\{id\}/);
});
