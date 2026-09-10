/**
 * End-to-end smoke: ride request → driver notify,
 * order → merchant notify, arrive → customer outside alert + OTP complete.
 *
 * Usage: npx tsx scripts/smoke-notify.ts
 * Requires: DATABASE_URL (uses Prisma directly) + optional SMOKE_BASE_URL
 */
import "dotenv/config";
// Fixture writers must be explicitly enabled against an isolated test environment.
if (process.env.ALLOW_MOCK_DATA !== "true" || process.env.NODE_ENV === "production") {
  throw new Error("Mock data is disabled. Use an isolated test environment with ALLOW_MOCK_DATA=true.");
}

import { assertFixtureDatabase } from "./fixture-target";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

// Seeding the database the pilot runs on is the other half of this footgun.
assertFixtureDatabase();


const base = (process.env.SMOKE_BASE_URL || "http://localhost:3000").replace(
  /\/$/,
  "",
);

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL required");
    process.exit(1);
  }

  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({ adapter });

  const stamp = Date.now();
  console.log(`Notify smoke · API ${base} · stamp ${stamp}\n`);

  // --- Ensure online driver + merchant exist ---
  const driverUser = await prisma.user.upsert({
    where: { email: "captain.smoke@nowww.local" },
    update: { role: "DRIVER", name: "Smoke General" },
    create: {
      email: "captain.smoke@nowww.local",
      phone: `+2782${String(stamp).slice(-7)}`,
      name: "Smoke General",
      role: "DRIVER",
    },
  });

  let driver = await prisma.driver.findUnique({
    where: { userId: driverUser.id },
  });
  if (!driver) {
    driver = await prisma.driver.create({
      data: {
        userId: driverUser.id,
        vehicle: "Toyota Smoke · ND 000",
        status: "ONLINE",
        currentLat: -29.73,
        currentLng: 31.06,
      },
    });
  } else {
    driver = await prisma.driver.update({
      where: { id: driver.id },
      data: { status: "ONLINE", currentLat: -29.73, currentLng: 31.06 },
    });
  }

  const merchantUser = await prisma.user.upsert({
    where: { email: "merchant.smoke@nowww.local" },
    update: { role: "VENDOR", name: "Smoke Merchant" },
    create: {
      email: "merchant.smoke@nowww.local",
      phone: `+2783${String(stamp).slice(-7)}`,
      name: "Smoke Merchant",
      role: "VENDOR",
    },
  });

  let vendor = await prisma.vendor.findUnique({
    where: { userId: merchantUser.id },
  });
  if (!vendor) {
    vendor = await prisma.vendor.create({
      data: {
        userId: merchantUser.id,
        businessName: "Smoke Liquor Box",
        services: ["LIQUOR", "GROCERY", "DELIVERY"],
      },
    });
  }

  // Clear prior unread job/order noise for clean counts (optional)
  await prisma.notification.deleteMany({
    where: {
      userId: { in: [driverUser.id, merchantUser.id] },
      type: { in: ["JOB_REQUEST", "ORDER_PLACED"] },
      createdAt: { gte: new Date(Date.now() - 60_000) },
    },
  });

  // ========== 1) RIDE booking via API → drivers notified ==========
  console.log("1) POST ride booking…");
  const rideRes = await fetch(`${base}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "RIDE",
      total: 145,
      userName: "Smoke Rider",
      userEmail: `rider+${stamp}@nowww.local`,
      pickup: { address: "Umhlanga Ridge", lat: -29.725, lng: 31.065 },
      dropoff: { address: "King Shaka Airport", lat: -29.614, lng: 31.119 },
    }),
  });
  const rideData = await rideRes.json();
  assert(rideRes.ok, `ride booking failed: ${rideData.error || rideRes.status}`);
  const ride = rideData.booking;
  assert(ride?.id, "no ride id");
  assert(ride.otpCode && ride.otpCode.length === 4, "ride missing 4-digit OTP");
  console.log(`   booking ${ride.id} · OTP ${ride.otpCode}`);
  console.log(
    `   notify meta: drivers=${ride.notify?.driversNotified} merchants=${ride.notify?.merchantsNotified}`,
  );

  const driverJobNotifs = await prisma.notification.findMany({
    where: {
      userId: driverUser.id,
      type: "JOB_REQUEST",
      createdAt: { gte: new Date(Date.now() - 30_000) },
    },
  });
  assert(
    driverJobNotifs.some(
      (n) =>
        n.data &&
        typeof n.data === "object" &&
        (n.data as { bookingId?: string }).bookingId === ride.id,
    ) || driverJobNotifs.length > 0,
    "driver did not receive JOB_REQUEST notification",
  );
  console.log(`   ✓ driver notified (${driverJobNotifs.length} JOB_REQUEST)`);

  const customerNotifs = await prisma.notification.findMany({
    where: { userId: ride.userId, type: "BOOKING_CREATED" },
  });
  assert(customerNotifs.length >= 1, "customer missing BOOKING_CREATED");
  console.log(`   ✓ customer booking alert`);

  // ========== 2) LIQUOR order → merchants notified ==========
  console.log("\n2) POST liquor order…");
  const orderRes = await fetch(`${base}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "LIQUOR",
      total: 320,
      userName: "Smoke Shopper",
      userEmail: `shopper+${stamp}@nowww.local`,
      pickup: { address: "Merchant pick", lat: -29.74, lng: 31.05 },
      dropoff: { address: "Home Durban North", lat: -29.78, lng: 31.04 },
    }),
  });
  const orderData = await orderRes.json();
  assert(
    orderRes.ok,
    `order booking failed: ${orderData.error || orderRes.status}`,
  );
  const order = orderData.booking;
  assert(order?.id, "no order id");
  assert(order.otpCode, "order missing OTP");

  const merchantNotifs = await prisma.notification.findMany({
    where: {
      userId: merchantUser.id,
      type: "ORDER_PLACED",
      createdAt: { gte: new Date(Date.now() - 30_000) },
    },
  });
  assert(merchantNotifs.length > 0, "merchant did not receive ORDER_PLACED");
  console.log(
    `   ✓ merchant notified (${merchantNotifs.length} ORDER_PLACED) · booking ${order.id}`,
  );

  // ========== 3) Driver accept → start → arrive → customer outside alert ==========
  console.log("\n3) Driver lifecycle + customer outside alert…");
  const headers = {
    "Content-Type": "application/json",
    "X-Nowww-User-Id": driverUser.id,
    "X-Nowww-Email": driverUser.email,
  };

  const acceptRes = await fetch(`${base}/api/drivers/jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "accept", bookingId: ride.id }),
  });
  const acceptData = await acceptRes.json();
  assert(acceptRes.ok, `accept failed: ${acceptData.error}`);
  console.log(`   ✓ accept → ${acceptData.booking?.status}`);

  const startRes = await fetch(`${base}/api/drivers/jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "start", bookingId: ride.id }),
  });
  const startData = await startRes.json();
  assert(startRes.ok, `start failed: ${startData.error}`);
  console.log(`   ✓ start → ${startData.booking?.status}`);

  const arriveRes = await fetch(`${base}/api/drivers/jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "arrive", bookingId: ride.id }),
  });
  const arriveData = await arriveRes.json();
  assert(arriveRes.ok, `arrive failed: ${arriveData.error}`);
  assert(arriveData.booking?.status === "ARRIVED", "status not ARRIVED");
  console.log(`   ✓ arrive → ARRIVED`);

  const outside = await prisma.notification.findMany({
    where: {
      userId: ride.userId,
      type: "DRIVER_ARRIVED",
    },
  });
  assert(outside.length >= 1, "customer missing DRIVER_ARRIVED (outside) alert");
  console.log(`   ✓ customer outside alert: "${outside[0].title}"`);

  // Live tracking API
  const liveRes = await fetch(
    `${base}/api/drivers/live?bookingId=${ride.id}`,
  );
  const liveData = await liveRes.json();
  assert(liveRes.ok, "live tracking failed");
  assert(Array.isArray(liveData.drivers), "no drivers array");
  console.log(
    `   ✓ live tracking · ${liveData.drivers.length} driver pin(s) · booking=${Boolean(liveData.booking)}`,
  );

  // Complete without OTP should fail
  const badComplete = await fetch(`${base}/api/drivers/jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "complete", bookingId: ride.id }),
  });
  assert(badComplete.status === 400, "complete without OTP should fail");
  console.log(`   ✓ complete blocked without OTP`);

  // Complete with OTP
  const okComplete = await fetch(`${base}/api/drivers/jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      action: "complete",
      bookingId: ride.id,
      otp: ride.otpCode,
    }),
  });
  const completeData = await okComplete.json();
  assert(okComplete.ok, `complete with OTP failed: ${completeData.error}`);
  assert(completeData.booking?.status === "COMPLETED", "not COMPLETED");
  console.log(`   ✓ complete with OTP → COMPLETED`);

  // Notifications API for customer
  const notifRes = await fetch(`${base}/api/notifications`, {
    headers: {
      "X-Nowww-User-Id": ride.userId,
    },
  });
  const notifData = await notifRes.json();
  assert(notifRes.ok, "notifications API failed");
  assert(
    Array.isArray(notifData.notifications) &&
      notifData.notifications.length > 0,
    "customer notifications empty",
  );
  console.log(
    `   ✓ customer notifications API · ${notifData.notifications.length} items · unread ${notifData.unreadCount}`,
  );

  // Track page
  const trackRes = await fetch(`${base}/track/${ride.id}`);
  assert(trackRes.ok, `track page ${trackRes.status}`);
  console.log(`   ✓ track page OK`);

  console.log("\nALL NOTIFY / OTP / TRACK CHECKS PASSED");
  await prisma.$disconnect();
  process.exit(0);
}

main().catch(async (e) => {
  console.error("\nFAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
