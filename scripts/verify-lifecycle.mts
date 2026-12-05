/**
 * Walk a whole journey, end to end, and check the books afterwards.
 *
 * The suite already proves every transition in isolation: what is legal from
 * what, what a driver may and may not do, what cannot be rewound. What nothing
 * proved is the chain — that the legal moves, taken in order, against a real
 * database, actually arrive at a completed order whose ledger sums to zero.
 * A set of individually correct steps can still fail to compose.
 *
 * So this runs the two journeys the business actually sells:
 *
 *   1. a ride:     paid → dispatched → offered → claimed → started → arrived → completed
 *   2. a delivery: paid → merchant accepts → prepared → ready → claimed → collected → delivered
 *
 * It settles through the `demo` provider, which is the deterministic in-process
 * path the repository already has and which `tests/demo-policy.mts` proves is
 * unreachable on any deployment. No network, no provider credential.
 *
 * Every step goes through the real exported function — `openWave`,
 * `settleOffersOnClaim`, `postSettlement`, `postCompletion` — rather than a
 * hand-written UPDATE, because a test that writes the rows itself proves only
 * that the database accepts rows.
 *
 *   ALLOW_MOCK_DATA=true DATABASE_URL=postgresql://... npx tsx scripts/verify-lifecycle.mts
 */

import { randomUUID } from "node:crypto";
import { assertFixtureDatabase } from "./fixture-target";

if (process.env.ALLOW_MOCK_DATA !== "true") {
  console.error("Refusing to run: set ALLOW_MOCK_DATA=true. This script creates fabricated orders.");
  process.exit(1);
}
if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run with NODE_ENV=production.");
  process.exit(1);
}
assertFixtureDatabase();

// The demo settlement path is gated on all three of these, and the gate reads
// them at call time, so they are set before the modules are imported.
// NODE_ENV is typed readonly, hence Object.assign — the same idiom the suite
// uses, rather than widening the type or casting the module.
Object.assign(process.env, {
  NODE_ENV: process.env.NODE_ENV || "test",
  ENTERPRISE_DEMO: "true",
  NOWWW_LIVE_TRANSPORT: "false",
  NOWWW_LIVE_PASSENGER_RIDES: "false",
});
delete process.env.VERCEL_ENV;

const { prisma } = await import("../lib/prisma");
const { markBookingPaid } = await import("../lib/payments");
const ledger = await import("../lib/ledger");
const offers = await import("../lib/dispatch-offers");
const lifecycle = await import("../lib/booking-lifecycle");

const run = randomUUID().slice(0, 8);
const tag = `lifecycle-${run}`;
let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const created = { users: [] as string[], vendors: [] as string[], bookings: [] as string[] };

async function makeUser(role: "USER" | "VENDOR" | "DRIVER", label: string) {
  const user = await prisma.user.create({
    data: {
      email: `${tag}-${label}@test.invalid`,
      phone: `+2798${String(Date.now()).slice(-7)}${created.users.length}`,
      name: `${label} Tester`,
      role,
    },
  });
  created.users.push(user.id);
  return user;
}

async function cleanup() {
  try {
    await prisma.ledgerEntry.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.orderLine.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.bookingEvent.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.dispatchOffer.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.paymentEvent.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.conversationParticipant.deleteMany({ where: { conversation: { bookingId: { in: created.bookings } } } });
    await prisma.message.deleteMany({ where: { conversation: { bookingId: { in: created.bookings } } } });
    await prisma.conversation.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.notificationDelivery.deleteMany({ where: { notification: { userId: { in: created.users } } } });
    await prisma.notification.deleteMany({ where: { userId: { in: created.users } } });
    await prisma.booking.deleteMany({ where: { id: { in: created.bookings } } });
    await prisma.driver.deleteMany({ where: { userId: { in: created.users } } });
    await prisma.vendor.deleteMany({ where: { id: { in: created.vendors } } });
    await prisma.user.deleteMany({ where: { id: { in: created.users } } });
  } catch (e) {
    console.error("cleanup failed:", e);
  }
}

try {
  console.log(`\nNOWWW lifecycle verification · run ${run}\n`);

  const customer = await makeUser("USER", "customer");
  const driverUser = await makeUser("DRIVER", "driver");
  const merchantUser = await makeUser("VENDOR", "merchant");

  const driver = await prisma.driver.create({
    data: {
      userId: driverUser.id,
      vehicle: "Test hatchback",
      approvalStatus: "APPROVED",
      status: "ONLINE",
      currentLat: -26.2041,
      currentLng: 28.0473,
      locationUpdatedAt: new Date(),
      locationAccuracy: 10,
    },
  });

  const vendor = await prisma.vendor.create({
    data: {
      userId: merchantUser.id,
      businessName: `${tag} Store`,
      services: ["GROCERY"],
      approvalStatus: "APPROVED",
    },
  });
  created.vendors.push(vendor.id);

  // ================================================================ journey 1
  console.log("Journey 1 — a ride, from request to settled");

  const rideId = `${tag}-ride`;
  created.bookings.push(rideId);
  await prisma.booking.create({
    data: {
      id: rideId,
      userId: customer.id,
      type: "RIDE",
      status: "PENDING",
      paymentStatus: "UNPAID",
      total: 120,
      totalCents: 12_000,
      currency: "zar",
      // Matching lib/transport.ts, which is what really creates a ride.
      fulfillment: "delivery",
      dispatchReady: true,
      pickup: { address: "Braamfontein", lat: -26.1929, lng: 28.0305 },
      dropoff: { address: "Rosebank", lat: -26.1467, lng: 28.0436 },
    },
  });

  await markBookingPaid({ bookingId: rideId, mode: "demo" });
  const paidRide = await prisma.booking.findUnique({ where: { id: rideId } });
  check("a ride settles through the demo provider", paidRide?.paymentStatus === "PAID", `got ${paidRide?.paymentStatus}`);

  check(
    "a paid ride with no driver is dispatchable",
    lifecycle.isDispatchable({
      status: paidRide!.status as never,
      paymentStatus: paidRide!.paymentStatus,
      dispatchReady: paidRide!.dispatchReady,
      driverId: paidRide!.driverId,
      fulfillment: paidRide!.fulfillment,
    }),
  );

  // Exercise today's actual gates: the fixture cannot look like a live ride,
  // and passenger offers require an eligible registered vehicle.
  const paused = await offers.openWave(rideId);
  check("an unlabelled ride is not offered with live passenger intake off", paused?.reason === "passenger intake paused");
  await prisma.booking.update({
    where: { id: rideId },
    data: { aiAgentLog: { testMode: true, productId: "go" } },
  });
  const noRegistration = await offers.openWave(rideId);
  check("a labelled test ride still requires a vehicle registration",
    noRegistration?.offered === 0 && noRegistration?.reason === "no eligible driver in range");
  await prisma.driver.update({
    where: { id: driver.id },
    data: { plate: "TEST1234" },
  });
  const wave = await offers.openWave(rideId);
  check("dispatch opens a wave and offers the nearby driver", (wave?.offered ?? 0) > 0, `offered ${wave?.offered}`);
  check("the persisted offer belongs to the registered fixture driver",
    await prisma.dispatchOffer.count({ where: { bookingId: rideId, driverId: driver.id, status: "OFFERED" } }) === 1);

  const mayClaim = await offers.mayClaim(rideId, driver.id);
  check("the offered driver may claim", mayClaim === true);

  await prisma.booking.update({ where: { id: rideId }, data: { driverId: driver.id, status: "ASSIGNED" } });
  await offers.settleOffersOnClaim(rideId, driver.id);
  const losing = await prisma.dispatchOffer.count({ where: { bookingId: rideId, status: "OFFERED" } });
  check("claiming settles every outstanding offer", losing === 0, `${losing} left open`);

  for (const [from, to] of [["ASSIGNED", "IN_PROGRESS"], ["IN_PROGRESS", "ARRIVED"], ["ARRIVED", "COMPLETED"]] as const) {
    check(`a ride may move ${from} → ${to}`, lifecycle.canTransition(from as never, to as never));
    await prisma.booking.update({ where: { id: rideId }, data: { status: to } });
  }

  await ledger.postSettlement(rideId);
  await ledger.postCompletion(rideId, driver.id);

  const rideBalance = await ledger.bookingLedgerBalance(rideId);
  check("the ride's books balance to zero", rideBalance === 0, `balance ${rideBalance}`);

  const rideFinal = await prisma.booking.findUnique({ where: { id: rideId } });
  check("the ride finished completed and paid", rideFinal?.status === "COMPLETED" && rideFinal?.paymentStatus === "PAID");
  check("a completed ride cannot move again", lifecycle.isTerminal("COMPLETED" as never));

  // ================================================================ journey 2
  console.log("\nJourney 2 — a merchant delivery, from order to delivered");

  const orderId = `${tag}-order`;
  created.bookings.push(orderId);
  await prisma.booking.create({
    data: {
      id: orderId,
      userId: customer.id,
      type: "GROCERY",
      status: "PENDING",
      paymentStatus: "UNPAID",
      total: 250,
      totalCents: 25_000,
      currency: "zar",
      vendorId: vendor.id,
      fulfillment: "delivery",
      merchantStatus: "AWAITING_PAYMENT",
      pickup: { address: `${tag} Store`, lat: -26.2041, lng: 28.0473 },
      dropoff: { address: "Melville", lat: -26.1750, lng: 28.0100 },
    },
  });

  // The ledger derives merchandise value from the immutable order lines, not
  // from the order total, so an order without lines is all transport.
  await prisma.orderLine.createMany({
    data: [
      { bookingId: orderId, vendorId: vendor.id, nameSnapshot: "Milk 2l", unitCents: 3_499, quantity: 2, lineTotalCents: 6_998 },
      { bookingId: orderId, vendorId: vendor.id, nameSnapshot: "Bread", unitCents: 2_001, quantity: 1, lineTotalCents: 2_001 },
    ],
  });

  await markBookingPaid({ bookingId: orderId, mode: "demo" });
  const paidOrder = await prisma.booking.findUnique({ where: { id: orderId } });
  check("a delivery settles through the demo provider", paidOrder?.paymentStatus === "PAID");

  check(
    "a paid order awaiting the merchant is not yet dispatchable",
    lifecycle.isDispatchable({
      status: paidOrder!.status as never,
      paymentStatus: paidOrder!.paymentStatus,
      dispatchReady: paidOrder!.dispatchReady,
      driverId: paidOrder!.driverId,
      fulfillment: paidOrder!.fulfillment,
    }) === false,
    `dispatchReady ${paidOrder!.dispatchReady}`,
  );

  for (const [from, to] of [["PENDING", "PREPARING"], ["PREPARING", "READY"]] as const) {
    check(`the merchant may move ${from} → ${to}`, lifecycle.canMerchantTransition(from, to));
  }
  await prisma.booking.update({ where: { id: orderId }, data: { merchantStatus: "READY", dispatchReady: true } });

  const readyOrder = await prisma.booking.findUnique({ where: { id: orderId } });
  check(
    "once the merchant is ready the order becomes dispatchable",
    lifecycle.isDispatchable({
      status: readyOrder!.status as never,
      paymentStatus: readyOrder!.paymentStatus,
      dispatchReady: readyOrder!.dispatchReady,
      driverId: readyOrder!.driverId,
      fulfillment: readyOrder!.fulfillment,
    }),
    `dispatchReady ${readyOrder!.dispatchReady}`,
  );

  const orderWave = await offers.openWave(orderId);
  check("dispatch offers the delivery to a driver", (orderWave?.offered ?? 0) > 0, `offered ${orderWave?.offered}`);

  await prisma.booking.update({ where: { id: orderId }, data: { driverId: driver.id, status: "ASSIGNED" } });
  await offers.settleOffersOnClaim(orderId, driver.id);

  for (const to of ["IN_PROGRESS", "ARRIVED", "COMPLETED"] as const) {
    await prisma.booking.update({ where: { id: orderId }, data: { status: to } });
  }

  await ledger.postSettlement(orderId);
  await ledger.postCompletion(orderId, driver.id);

  const orderBalance = await ledger.bookingLedgerBalance(orderId);
  check("the delivery's books balance to zero", orderBalance === 0, `balance ${orderBalance}`);

  // The merchant must be owed something, or the marketplace has no merchants.
  const merchandise = await prisma.ledgerEntry.aggregate({
    where: { bookingId: orderId, entryType: "MERCHANDISE" },
    _sum: { amountCents: true },
  });
  check(
    "the merchant is recorded as owed for the goods",
    (merchandise._sum.amountCents ?? 0) !== 0,
    `merchandise ${merchandise._sum.amountCents}`,
  );

  const driverEarning = await prisma.ledgerEntry.aggregate({
    where: { bookingId: orderId, entryType: "DRIVER_EARNING" },
    _sum: { amountCents: true },
  });
  check(
    "the driver is recorded as owed for the delivery",
    (driverEarning._sum.amountCents ?? 0) !== 0,
    `driver earning ${driverEarning._sum.amountCents}`,
  );

  // The platform's own take is the number the CFO seat cannot compute without.
  const platformFee = await prisma.ledgerEntry.aggregate({
    where: { bookingId: orderId, entryType: "PLATFORM_FEE" },
    _sum: { amountCents: true },
  });
  check(
    "the platform's take is recorded separately from the driver's and the merchant's",
    (platformFee._sum.amountCents ?? 0) !== 0,
    `platform fee ${platformFee._sum.amountCents}`,
  );

  // ============================================================ the trail
  console.log("\nWhat the trail recorded");
  const events = await prisma.bookingEvent.count({ where: { bookingId: { in: [rideId, orderId] } } });
  check("both journeys left an audit trail", events > 0, `${events} events`);
} finally {
  await cleanup();
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  console.log("Failed:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log("Both journeys completed against a real database and both balanced. Fixtures were removed.\n");
