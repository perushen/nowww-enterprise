import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database. The open-job feed is the one place where a booking is
// shown to someone who has no relationship with it yet — every approved online
// General inside the dispatch radius sees it. What it may carry is therefore a
// privacy boundary, not a rendering detail: a customer's dialable number and
// the handover codes belong to the assignment, not to the advertisement.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const point = { address: "12 Test Road", lat: -29.85, lng: 31.02 };

const customer = {
  id: "customer", email: "customer@test.invalid", name: "Customer",
  phone: "+27821111101", role: "USER",
};

const driverRow = {
  id: "general", userId: "driver", rideProduct: "go",
  status: "ONLINE", approvalStatus: "APPROVED",
  currentLat: point.lat, currentLng: point.lng,
  locationUpdatedAt: new Date(), locationAccuracy: 10,
  user: { name: "General" },
};

const open = {
  id: "openJob", userId: "customer", type: "GROCERY", status: "PENDING",
  paymentStatus: "PAID", vendorId: "store", driverId: null,
  fulfillment: "delivery", merchantStatus: "READY", dispatchReady: true,
  pickup: point, dropoff: point, total: 120, totalCents: 12000, currency: "zar",
  otpCode: "111111", pickupCode: "222222", otpAttempts: 0,
  otpVerified: false, pickupVerified: false, aiAgentLog: { testMode: true },
  createdAt: new Date(),
};

// Prisma returns exactly the relation fields a query selects, so the double
// honours `include` instead of always attaching the whole customer. Otherwise
// a test would pass on a response the route never actually asked for.
function withInclude(row: Row, include?: Row): Row {
  const user = (include?.user as { select?: Record<string, boolean> } | undefined)?.select;
  if (!user) return structuredClone(row);
  const projected: Row = {};
  for (const [field, wanted] of Object.entries(user)) {
    if (wanted) projected[field] = customer[field as keyof typeof customer];
  }
  return { ...structuredClone(row), user: projected };
}

Object.assign(globalThis, {
  prisma: {
    user: {
      findUnique: async ({ where }: { where: Row }) =>
        where.id === "driver"
          ? { id: "driver", email: "driver@test.invalid", name: "General", phone: "+27821111102", role: "DRIVER" }
          : null,
    },
    driver: { findUnique: async () => structuredClone(driverRow) },
    onboardingDocument: { findMany: async () => [] },
    booking: {
      findMany: async ({ include }: { include?: Row }) => [withInclude(open, include)],
    },
    dispatchOffer: { findMany: async () => [] },
  },
});

const driverJobs = await import("../app/api/drivers/jobs/route");

const feed = async () => {
  const response = await driverJobs.GET(new Request("https://nowww.invalid/api/drivers/jobs", {
    headers: { "x-nowww-user-id": "driver" },
  }));
  assert.equal(response.status, 200);
  return response.json();
};

test("an unclaimed job never carries the customer's name or phone number", async () => {
  const { jobs } = await feed();
  assert.equal(jobs.length, 1);
  // Not even the name: who the customer is arrives with the assignment
  // (lib/driver-view.ts), not with an advert every General in range can read.
  assert.equal(jobs[0].user, undefined);
  assert.ok(!JSON.stringify(jobs).includes("Customer"));
  // Belt and braces: the number must not survive anywhere in the payload,
  // including a field added later that nobody thought to review.
  assert.ok(!JSON.stringify(jobs).includes(customer.phone));
});

test("an unclaimed job never carries a handover code", async () => {
  const { jobs } = await feed();
  assert.equal(jobs[0].otpCode, undefined);
  assert.equal(jobs[0].pickupCode, undefined);
  assert.ok(!JSON.stringify(jobs).includes("111111"));
  assert.ok(!JSON.stringify(jobs).includes("222222"));
});
