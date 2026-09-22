import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";

/**
 * What `/api/health` says the platform notifies about, checked against what it
 * can actually emit.
 *
 * `liveNotifications.lifecycle` is a hardcoded array of notification types. It
 * is read by operators during the pilot as a description of the system, which
 * makes it a claim — and the comment sitting directly above it in the health
 * route says "everything remaining in this object is derived". That sentence
 * was not true of this array.
 *
 * WHAT THIS REPLACES. The array advertised `BOOKING_CREATED`, which nothing in
 * the codebase emits: its only emitters were orphaned duplicates, removed
 * earlier. A hardcoded claim that has quietly become false is the same fault
 * class this codebase has already removed twice — `otpStrippedFromLists` and
 * `bookingsScopedByIdentity` were hardcoded `true` and are now asserted in
 * tests/handover-otp-exposure.mts, where they can fail. This is the same move
 * for the same reason: the claim now lives somewhere it can fail.
 *
 * It also caught the handover being wrong in the other direction. The known-gaps
 * list named `ORDER_PLACED` as a second dead type; it is emitted at
 * lib/notifications.ts and read by the merchant portal. Removing it would have
 * been a regression performed in the name of honesty.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO. It does not assert the array is
 * exhaustive. Thirty notification types are emitted and eleven are advertised,
 * because this list is the booking lifecycle rather than every message the
 * platform can send — chat, support and OTP types are correctly absent. An
 * exhaustiveness check here would fail on every new notification and teach the
 * next person to delete the test.
 *
 * The match is a string-literal search rather than call-graph analysis, so it
 * errs towards passing: a type mentioned but never actually sent would satisfy
 * it. That is the honest limit of a cheap tripwire, and it is still enough to
 * catch the thing that went wrong here, which was a name nothing referenced at
 * all.
 */

const SOURCE_DIRS = ["../app", "../lib"] as const;
const HEALTH_ROUTE = "api/health/route.ts";

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if ([".ts", ".tsx"].includes(extname(entry))) out.push(path);
  }
  return out;
}

const files = SOURCE_DIRS.flatMap((dir) => sourceFiles(new URL(dir, import.meta.url).pathname));
const healthSource = readFileSync(
  files.find((file) => file.endsWith(HEALTH_ROUTE))!,
  "utf8",
);

/** The types the endpoint currently advertises, read from the endpoint itself. */
function advertisedLifecycle(): string[] {
  const block = healthSource.match(/lifecycle:\s*\[([^\]]*)\]/);
  assert.ok(block, "health no longer publishes a lifecycle array — update or delete this test");
  return [...block[1].matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]);
}

/** Every file that could emit, with the health route itself excluded. */
const emitterSources = files
  .filter((file) => !file.endsWith(HEALTH_ROUTE))
  .map((file) => readFileSync(file, "utf8"));

function isEmittedAnywhere(type: string) {
  const literal = new RegExp(`["']${type}["']`);
  return emitterSources.some((source) => literal.test(source));
}

test("every notification type health advertises is emitted somewhere", () => {
  const advertised = advertisedLifecycle();
  assert.ok(advertised.length > 0, "the lifecycle array is empty");

  const phantom = advertised.filter((type) => !isEmittedAnywhere(type));
  assert.deepEqual(
    phantom,
    [],
    `/api/health advertises ${phantom.join(", ")}, which nothing emits. ` +
      "Either emit it or stop claiming it — an operator reads this list as a description of the system.",
  );
});

test("the lifecycle array is types, not prose", () => {
  for (const type of advertisedLifecycle()) {
    assert.match(type, /^[A-Z][A-Z_]*$/, `${type} is not a notification type`);
  }
});

/**
 * The booleans that used to sit beside the array are gone, and this is the
 * tripwire that keeps them gone.
 *
 * `inAppPolling`, `toastFanout`, `paymentAlerts` and `merchantAck` were all
 * hardcoded `true`, and `scripts/pilot-ready.ts` gated on all four at blocker
 * severity. A blocker reading constants cannot fail, so the go/no-go tool
 * reported the notification stack as verified on a deployment that had never
 * notified anybody. They are replaced by `lib/notification-receipt.ts`, which
 * counts rows.
 */
test("health does not publish hardcoded notification capability claims", () => {
  for (const claim of ["inAppPolling", "toastFanout", "paymentAlerts", "merchantAck"]) {
    assert.ok(
      !new RegExp(`${claim}:\\s*(true|false)`).test(healthSource),
      `health publishes ${claim} as a constant again. A capability claim nobody ` +
        "can falsify reads as verified; derive it from rows the way " +
        "lib/notification-receipt.ts does, or do not publish it.",
    );
  }
});

test("the notification types the evidence counts are types something emits", () => {
  const receiptPath = new URL("../lib/notification-receipt.ts", import.meta.url).pathname;
  const receipt = readFileSync(receiptPath, "utf8");
  const counted = [...receipt.matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]);
  assert.ok(counted.length > 0, "the receipt module counts no notification types");

  // The receipt module is itself under lib/, so its own literals are in the
  // corpus and would satisfy the search. An earlier version of this test could
  // not fail for that reason — found by adding a phantom type and watching
  // nothing happen, which is the whole argument for breaking a guard on purpose.
  const elsewhere = files
    .filter((file) => !file.endsWith(HEALTH_ROUTE) && file !== receiptPath)
    .map((file) => readFileSync(file, "utf8"));
  const emittedOutsideReceipt = (type: string) =>
    elsewhere.some((source) => new RegExp(`["']${type}["']`).test(source));

  const phantom = counted.filter((type) => !emittedOutsideReceipt(type));
  assert.deepEqual(
    phantom,
    [],
    `lib/notification-receipt.ts looks for ${phantom.join(", ")}, which nothing emits. ` +
      "Evidence gathered on a type that is never written is evidence that can never arrive.",
  );
});
