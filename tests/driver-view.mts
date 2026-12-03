import assert from "node:assert/strict";
import test from "node:test";

/**
 * What a General may see about a job, before and after taking it.
 *
 * The open feed used to carry every booking field to every online General in
 * range: the customer's name, home address and coordinates, the basket, and
 * the payment provider's references. These tests hold the feed to what a
 * General needs to decide, and the assignment to what they need to deliver.
 */
const { openJobForDriver, assignedJobForDriver, areaOf } = await import("../lib/driver-view");

const booking = {
  id: "b1", type: "GROCERY", status: "PENDING", createdAt: new Date("2026-10-03T10:00:00Z"),
  paymentStatus: "PAID", fulfillment: "delivery",
  userId: "customer-user-id",
  pickup: { address: "FreshStop at Astron, 117 Craigieburn Drive, Umkomaas", lat: -30.2097, lng: 30.7606 },
  dropoff: { address: "12 Seaview Road, Umkomaas, KwaZulu-Natal, 4170", lat: -30.2040, lng: 30.8010 },
  total: 540, totalCents: 54000,
  orderLines: [{ lineTotalCents: 50000 }],
  vendor: { businessName: "FreshStop at Astron Umkomaas" },
  user: { name: "Thandi Customer", phone: "+27821234567" },
  stripeSessionId: "cs_secret", stripePaymentIntentId: "pi_secret", ozowReference: "oz_ref", paymentProvider: "paystack",
  aiAgentLog: { items: [{ name: "Milk", unitCents: 2000 }], route: { geometry: { coordinates: [[30.76, -30.21]] } } },
  otpCode: "908172", pickupCode: "736251", creditAppliedCents: 0, otpVerified: false,
};

test("an open job shows where to collect, the area it goes to, how far and the pay, and nothing else", () => {
  const job = openJobForDriver(booking);
  assert.deepEqual(Object.keys(job).sort(), ["createdAt", "dropoffArea", "earnCents", "id", "parcel", "paymentStatus", "pickup", "store", "tripKm", "type"]);
  assert.equal(job.store, "FreshStop at Astron Umkomaas");
  assert.equal(job.pickup.address, "FreshStop at Astron, 117 Craigieburn Drive, Umkomaas", "a store's door is where the General goes");
  assert.equal(job.dropoffArea, "Umkomaas");
  assert.equal(job.earnCents, 3200);
  assert.ok(job.tripKm! > 3 && job.tripKm! < 5);
  const text = JSON.stringify(job);
  for (const secret of ["Thandi", "+2782", "Seaview", "-30.204", "customer-user-id", "cs_secret", "pi_secret", "oz_ref", "908172", "736251", "Milk"]) {
    assert.equal(text.includes(secret), false, `the open feed carried ${secret}`);
  }
});

test("a ride's pickup is a person's location, so only its area is shown before accepting", () => {
  const ride = { ...booking, type: "RIDE", vendor: null, orderLines: [], pickup: { address: "7 Marine Drive, Umkomaas", lat: -30.2, lng: 30.79 } };
  const job = openJobForDriver(ride);
  assert.equal(job.pickup.address, "Umkomaas");
  assert.equal(JSON.stringify(job).includes("Marine Drive"), false);
});

test("an accepted job gives the exact places and customer name while contact stays in scoped chat", () => {
  const job = assignedJobForDriver({ ...booking, status: "ASSIGNED" });
  assert.equal(job.dropoff?.address, "12 Seaview Road, Umkomaas, KwaZulu-Natal, 4170");
  assert.deepEqual(job.user, { name: "Thandi Customer", phone: null });
  const text = JSON.stringify(job);
  for (const secret of ["+27821234567", "customer-user-id", "cs_secret", "pi_secret", "oz_ref", "908172", "736251", "Milk", "paystack"]) {
    assert.equal(text.includes(secret), false, `an assignment carried ${secret}`);
  }
});

test("an area is never a street", () => {
  assert.equal(areaOf("12 Seaview Road, Umkomaas, KwaZulu-Natal, 4170"), "Umkomaas");
  assert.equal(areaOf("Umkomaas Main Beach"), "Umkomaas Main Beach");
  assert.equal(areaOf("45 Long Street"), "Nearby");
  assert.equal(areaOf(undefined), "Nearby");
});
