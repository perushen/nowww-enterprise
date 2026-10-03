import assert from "node:assert/strict";
import test from "node:test";

/**
 * Refunds a customer is owed, on /admin/payments.
 *
 * Cancelled, still PAID, a refund asked for and never confirmed: until now that
 * money was visible nowhere. The merchant-timeout marker is a REFUND_REQUESTED
 * that refunds nothing, so it must not put an order on the list by itself.
 * Isolated: no database.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.ADMIN_REQUIRE_AUTH;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);

const event = (name: string, minutesAgo: number, metadata: Row | null = null) => ({
  event: name, metadata, createdAt: ago(minutesAgo),
});

const cancelledPaid: Row[] = [
  {
    id: "refund-failed", type: "GROCERY", total: 150, totalCents: 15000, currency: "zar", paymentProvider: "stripe",
    lifecycleUpdatedAt: ago(30), user: { name: "Thandi" }, vendor: { businessName: "Umkomaas Spar" },
    events: [
      event("REFUND_REQUESTED", 30, { reason: "dispatch failure" }),
      event("REFUND_FAILED", 29, { reason: "payment provider unavailable" }),
      event("REFUND_REQUESTED", 10, { reason: "refund retry" }),
      event("REFUND_FAILED", 9, { providerStatus: "pending" }),
    ],
  },
  {
    id: "refund-pending", type: "RIDE", total: 80, totalCents: 8000, currency: "zar", paymentProvider: "paystack",
    lifecycleUpdatedAt: ago(5), user: { name: "Sipho" }, vendor: null,
    events: [event("REFUND_REQUESTED", 5, { reason: "cancellation" })],
  },
  {
    // Failed before the provider was even asked: only REFUND_FAILED, which the
    // recovery sweep does not retry. It must still be seen.
    id: "failed-before-asking", type: "GROCERY", total: 60, totalCents: 6000, currency: "zar", paymentProvider: "stripe",
    lifecycleUpdatedAt: ago(15), user: { name: "Ayanda" }, vendor: { businessName: "Spar" },
    events: [event("REFUND_FAILED", 15, { reason: "Order cancelled. Refund needs support: payment reference is unavailable." })],
  },
  {
    // Only the escalation marker: the store went quiet, nobody asked for money
    // back -- but the order was then cancelled while paid, so it is owed.
    id: "marker-only", type: "GROCERY", total: 90, totalCents: 9000, currency: "zar", paymentProvider: "stripe",
    lifecycleUpdatedAt: ago(20), user: { name: "Lwazi" }, vendor: { businessName: "Spar" },
    events: [event("REFUND_REQUESTED", 20, { reason: "merchant timeout", escalated: true })],
  },
];

Object.assign(globalThis, {
  prisma: {
    paymentEvent: { findMany: async () => [] },
    booking: {
      findMany: async ({ where }: { where: Row }) => {
        if (where.status !== "CANCELLED") return [];
        return cancelledPaid.map((b) => ({
          ...b,
          // What the route's nested `events` query asks for: newest first.
          events: [...(b.events as Array<{ createdAt: Date }>)].sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime()),
        }));
      },
    },
  },
});

const route = await import("../app/api/admin/payments/route");

test("every cancelled, still-paid order is listed; the merchant-timeout marker is not counted as a refund request", async () => {
  const res = await route.GET(new Request("https://nowww.invalid/api/admin/payments"));
  assert.equal(res.status, 200);
  const data = await res.json();
  const ids = data.refunds.map((r: Row) => r.bookingId).sort();
  assert.deepEqual(ids, ["failed-before-asking", "marker-only", "refund-failed", "refund-pending"]);

  const failed = data.refunds.find((r: Row) => r.bookingId === "refund-failed");
  assert.equal(failed.state, "failed");
  assert.equal(failed.attempts, 2);
  assert.equal(failed.requestReason, "refund retry");
  assert.equal(failed.lastFailure.reason, "Provider says the refund is pending", "not the older failure");
  assert.equal(failed.merchant, "Umkomaas Spar");
  assert.equal(failed.amountCents, 15000);

  const pending = data.refunds.find((r: Row) => r.bookingId === "refund-pending");
  assert.equal(pending.state, "pending");
  assert.equal(pending.lastFailure, null);

  const neverAsked = data.refunds.find((r: Row) => r.bookingId === "failed-before-asking");
  assert.equal(neverAsked.state, "failed", "a refund that failed before it was requested vanished");
  assert.equal(neverAsked.attempts, 0);
  const marker = data.refunds.find((r: Row) => r.bookingId === "marker-only");
  assert.equal(marker.state, "not_requested", "the escalation marker was read as a refund request");
  assert.equal(marker.attempts, 0);

  assert.equal(data.exceptions, 4, "owed refunds count as exceptions");
});
