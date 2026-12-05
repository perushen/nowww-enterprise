import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * The handover code, and who is allowed to see it.
 *
 * `otpCode` and `pickupCode` are what a customer reads out to prove the right
 * person is collecting. A driver who can SEE the code does not need to be given
 * it, so a delivery can be marked handed over without ever meeting the
 * customer. That is the whole point of the code, and it is undone by one route
 * returning a booking row it fetched without thinking about it.
 *
 * The platform already strips them -- `publicBookingForDriver` exists and the
 * driver routes use it. This is the tripwire, because nothing enforced it.
 *
 * WHAT THIS REPLACES. `/api/health` published `otpStrippedFromLists: true` as a
 * hardcoded constant, next to `bookingsScopedByIdentity: true`. Neither was
 * derived from anything, neither was read by any caller, and no test enforced
 * either -- so both would have gone on reporting a property the code had
 * stopped having. A security claim nobody checks is worse than no claim: it
 * reads as verified. The claim now lives here, where it can fail.
 *
 * Customers and operators are deliberately not covered: the customer owns the
 * code and is the one who reads it out, and an operator can already see
 * everything. This is about the party the code is checked AGAINST.
 */

const SECRET_FIELDS = ["otpCode", "pickupCode"] as const;

function routeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...routeFiles(path));
    else if (entry === "route.ts") out.push(path);
  }
  return out;
}

const apiDir = new URL("../app/api", import.meta.url).pathname;
const files = routeFiles(apiDir);
const rel = (f: string) => f.slice(apiDir.length + 1);

test("there are driver routes to check at all", () => {
  // A path typo here would make every assertion below pass against nothing,
  // which is the failure mode this whole file exists to prevent.
  assert.ok(files.length > 10, `only found ${files.length} route files`);
  assert.ok(files.some((f) => rel(f).startsWith("drivers/")), "no driver routes found");
});

/**
 * Routes that read booking data through a narrow `select` naming only the
 * fields they need, rather than through the stripper.
 *
 * An allowlist rather than a pattern, on purpose. The first version of this
 * test looked for `prisma.booking.find` and accepted any file containing
 * `select:`, and it let a real regression through twice over: drivers/me
 * fetches bookings as `prisma.driver.findUnique({ include: { bookings } })`,
 * so the query was never matched, and the file's `select:` is on a nested
 * `user` relation, so the escape hatch would have applied to the wrong thing.
 * Deleting its stripper changed nothing and the test stayed green.
 *
 * So a new driver route touching booking data fails here until somebody looks
 * at it, which for a handover credential is the right amount of friction. The
 * next assertion checks these files do not name the codes in a select.
 */
const NARROW_SELECT = ["drivers/earnings/route.ts", "drivers/live/route.ts"];

test("a driver route that reads bookings must strip the handover code", () => {
  const offenders: string[] = [];
  for (const file of files.filter((f) => rel(f).startsWith("drivers/"))) {
    const name = rel(file);
    if (NARROW_SELECT.includes(name)) continue;
    const source = readFileSync(file, "utf8");
    // Booking rows reach a response whether they were queried directly or
    // pulled in through a relation, so both count.
    const readsBookings = /prisma\.booking\.find/.test(source) || /\bbookings\s*:\s*\{/.test(source);
    if (!readsBookings) continue;
    // The driver projections (lib/driver-view.ts) build their output field by
    // field and never copy a code; tests/driver-view.mts holds them to that.
    if (source.includes("publicBooking") || /\b(openJobForDriver|assignedJobForDriver)\b/.test(source)) continue;
    offenders.push(name);
  }
  assert.deepEqual(offenders, [],
    `these return booking data to a driver without stripping the handover code: ${offenders.join(", ")}`);
});

test("the allowlisted routes still exist, so the allowlist cannot rot into a blanket exemption", () => {
  for (const name of NARROW_SELECT) {
    assert.ok(files.some((f) => rel(f) === name), `${name} is allowlisted but no longer exists`);
  }
});

test("no route hands a driver the code they are supposed to be given", () => {
  const offenders: string[] = [];
  for (const file of files.filter((f) => rel(f).startsWith("drivers/"))) {
    const source = readFileSync(file, "utf8");
    for (const field of SECRET_FIELDS) {
      // Reading the stored code to COMPARE against what was typed is the
      // point of the route. Selecting it into a response shape is not, and
      // `select:` is what builds a response shape.
      const selected = new RegExp(`select:\\s*\\{[^}]*\\b${field}\\b`, "s").test(source);
      if (selected) offenders.push(`${rel(file)} selects ${field}`);
    }
  }
  assert.deepEqual(offenders, [], offenders.join("; "));
});

test("the stripper actually removes both codes, and keeps everything else", async () => {
  const { publicBookingForDriver, publicBookingsForDriver } = await import("../lib/otp");
  const booking = {
    id: "b1", status: "ASSIGNED", otpCode: "123456", pickupCode: "654321",
    total: 120, userId: "u1",
  };
  const stripped = publicBookingForDriver(booking) as Record<string, unknown>;
  assert.equal("otpCode" in stripped && stripped.otpCode !== undefined, false, "otpCode survived");
  assert.equal("pickupCode" in stripped && stripped.pickupCode !== undefined, false, "pickupCode survived");
  // A stripper that dropped the rest of the booking would break the driver app
  // rather than leak, but it would still be wrong.
  assert.equal(stripped.id, "b1");
  assert.equal(stripped.status, "ASSIGNED");
  assert.equal(stripped.total, 120);

  const list = publicBookingsForDriver([booking, { ...booking, id: "b2" }]) as Record<string, unknown>[];
  assert.equal(list.length, 2);
  for (const row of list) {
    assert.equal(row.otpCode, undefined, "a code survived the list form");
    assert.equal(row.pickupCode, undefined, "a code survived the list form");
  }
});

test("health does not publish a security claim nothing verifies", () => {
  const health = readFileSync(new URL("../app/api/health/route.ts", import.meta.url).pathname, "utf8");
  for (const claim of ["otpStrippedFromLists", "bookingsScopedByIdentity"]) {
    // The property assignment, not the name. The comment explaining why these
    // were removed is worth keeping, and must not trip the check that removed
    // them -- which is exactly what happened when this was written as a bare
    // `includes`.
    const published = new RegExp(`^\\s*${claim}\\s*:`, "m").test(health);
    assert.equal(published, false,
      `${claim} is published as a constant. It is not derived from anything and no caller reads it, `
      + "so it cannot fail when the property does. Assert it in a test instead.");
  }
});

test("a customer's own orders list carries no codes; the order's page does", () => {
  // The list was sent with both codes for every order. A store order's pickup
  // code is the store's, for the General, and the order's own page already
  // withheld it from the customer, so the list was the leak. Codes are for
  // one order's page, never a list (the pilot's POPIA rule).
  const route = readFileSync(new URL("../app/api/bookings/route.ts", import.meta.url), "utf8");
  assert.ok(!/includeOtp:\s*true/.test(route), "/api/bookings lists a customer's orders with their codes");
});

test("cancelling a store order does not hand the customer the store's pickup code", () => {
  const route = readFileSync(new URL("../app/api/bookings/[id]/cancel/route.ts", import.meta.url), "utf8");
  const reply = route.slice(route.lastIndexOf("return jsonOk("));
  assert.match(reply, /pickupCode:\s*undefined/, "the cancel reply returns the booking row with the store's code");
  assert.match(reply, /stripePaymentIntentId:\s*undefined/, "the cancel reply hands the customer the payment provider's references");
});
