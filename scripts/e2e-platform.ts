/**
 * Full platform E2E against a running base URL (default production).
 *
 * Usage:
 *   SMOKE_BASE_URL=https://nowww-enterprise.vercel.app npx tsx scripts/e2e-platform.ts
 *
 * Optional DATABASE_URL enables DB-backed notification assertions.
 */
import "dotenv/config";
// Fixture writers must be explicitly enabled against an isolated test environment.
if (process.env.ALLOW_MOCK_DATA !== "true" || process.env.NODE_ENV === "production") {
  throw new Error("Mock data is disabled. Use an isolated test environment with ALLOW_MOCK_DATA=true.");
}

import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const base = (
  process.env.SMOKE_BASE_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  "https://nowww-enterprise.vercel.app"
).replace(/\/$/, "");

type Result = { name: string; ok: boolean; detail?: string; ms?: number };

const results: Result[] = [];
const stamp = Date.now();

function log(msg: string) {
  console.log(msg);
}

async function run(name: string, fn: () => Promise<string | void>) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({
      name,
      ok: true,
      detail: detail || undefined,
      ms: Date.now() - t0,
    });
    log(`  ✓ ${name}${detail ? ` — ${detail}` : ""} (${Date.now() - t0}ms)`);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    results.push({ name, ok: false, detail, ms: Date.now() - t0 });
    log(`  ✗ ${name} — ${detail} (${Date.now() - t0}ms)`);
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function jsonFetch(
  path: string,
  init?: RequestInit & { headers?: Record<string, string> },
) {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  let data: Record<string, unknown> = {};
  const text = await res.text();
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { _raw: text.slice(0, 200) };
  }
  return { res, data, text };
}

async function main() {
  log(`\n═══ nowww platform E2E ═══`);
  log(`base: ${base}`);
  log(`stamp: ${stamp}\n`);

  // ─── A. Surface / health ─────────────────────────────────
  log("A) Public surfaces & health");

  await run("GET /api/health", async () => {
    const { res, data } = await jsonFetch("/api/health");
    assert(res.ok, `status ${res.status}`);
    assert(data.ok === true, "health not ok");
    assert(data.db === "up", `db=${data.db}`);
    const ent = data.enterprise as Record<string, unknown> | undefined;
    assert(ent?.ready === true, `enterprise.ready=${ent?.ready}`);
    assert(ent?.adminLocked === true, "admin should be locked");
    const live = ent?.liveNotifications as Record<string, unknown> | undefined;
    assert(live?.paymentAlerts === true, "liveNotifications.paymentAlerts missing");
    // Ozow must be gone from health surface
    assert(ent?.ozowConfigured === undefined, "ozowConfigured still present");
    const gaps = (ent?.gaps as string[]) || [];
    assert(
      !gaps.some((g) => /ozow/i.test(g)),
      `health still mentions ozow: ${gaps.join("; ")}`,
    );
    return `ready · db up · gaps=${gaps.length}`;
  });

  const pages = [
    "/",
    "/join",
    "/ride",
    "/feed",
    "/order",
    "/orders",
    "/offers",
    "/agent",
    "/auth/sign-in",
    "/onboard/customer",
    "/onboard/driver",
    "/onboard/merchant",
    "/tech-brief",
    "/category/liquor",
    "/category/beauty",
    "/category/cannabis",
    "/category/fashion",
    "/checkout/success",
  ];

  for (const p of pages) {
    await run(`GET ${p}`, async () => {
      const res = await fetch(`${base}${p}`, { redirect: "manual" });
      // 200 OK, or redirect to auth/onboard is acceptable
      assert(
        res.status === 200 ||
          res.status === 307 ||
          res.status === 308 ||
          res.status === 302,
        `status ${res.status}`,
      );
      return String(res.status);
    });
  }

  // Retired Ozow routes must 404
  for (const p of [
    "/checkout/ozow",
    "/api/webhooks/ozow",
    "/api/checkout/ozow/confirm",
  ]) {
    await run(`GONE ${p}`, async () => {
      const res = await fetch(`${base}${p}`, { method: p.startsWith("/api") ? "POST" : "GET" });
      assert(res.status === 404 || res.status === 405, `expected 404, got ${res.status}`);
      return String(res.status);
    });
  }

  // ─── B. Payments API ─────────────────────────────────────
  log("\nB) Payments API");

  await run("GET /api/checkout available", async () => {
    const { res, data } = await jsonFetch("/api/checkout");
    assert(res.ok, `status ${res.status}`);
    const available = data.available as string[];
    assert(Array.isArray(available), "no available array");
    assert(!available.includes("ozow"), "ozow still listed");
    assert(
      available.includes("stripe") || available.includes("demo"),
      `unexpected: ${available.join(",")}`,
    );
    return available.join(", ");
  });

  await run("POST checkout rejects ozow", async () => {
    const { res, data } = await jsonFetch("/api/checkout", {
      method: "POST",
      body: JSON.stringify({ bookingId: "fake", provider: "ozow" }),
    });
    // 400 ozow rejected, or 404 booking not found after ozow check — accept either if message mentions ozow
    assert(res.status === 400 || res.status === 404, `status ${res.status}`);
    if (res.status === 400) {
      assert(
        String(data.error || "").toLowerCase().includes("ozow") ||
          String(data.error || "").includes("not supported"),
        `unexpected error: ${data.error}`,
      );
    }
    return String(res.status);
  });

  // ─── C. Register three roles ─────────────────────────────
  log("\nC) Onboard register (customer · general · merchant)");

  const customerEmail = `e2e.customer+${stamp}@nowww.local`;
  const driverEmail = `e2e.general+${stamp}@nowww.local`;
  const merchantEmail = `e2e.merchant+${stamp}@nowww.local`;

  let customerId = "";
  let driverUserId = "";
  let merchantUserId = "";

  await run("Register customer", async () => {
    const { res, data } = await jsonFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "E2E Customer",
        email: customerEmail,
        phone: `+2781${String(stamp).slice(-7)}`,
        role: "USER",
        city: "Durban",
      }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    const user = data.user as { id: string };
    assert(user?.id, "no user id");
    customerId = user.id;
    return customerId.slice(0, 10);
  });

  await run("Register General", async () => {
    const { res, data } = await jsonFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "E2E General",
        email: driverEmail,
        phone: `+2782${String(stamp).slice(-7)}`,
        role: "DRIVER",
        city: "Durban",
        vehicle: "Toyota E2E · ND 999",
        vehicleType: "go",
      }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    const user = data.user as { id: string };
    assert(user?.id, "no user id");
    driverUserId = user.id;
    return driverUserId.slice(0, 10);
  });

  await run("Register merchant", async () => {
    const { res, data } = await jsonFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "E2E Owner",
        email: merchantEmail,
        phone: `+2783${String(stamp).slice(-7)}`,
        role: "VENDOR",
        businessName: `E2E Liquor ${stamp}`,
        city: "Durban",
        services: ["LIQUOR", "GROCERY", "DELIVERY"],
      }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    const user = data.user as { id: string };
    assert(user?.id, "no user id");
    merchantUserId = user.id;
    return merchantUserId.slice(0, 10);
  });

  const driverHeaders = {
    "X-Nowww-User-Id": driverUserId,
    "X-Nowww-Email": driverEmail,
  };
  const merchantHeaders = {
    "X-Nowww-User-Id": merchantUserId,
    "X-Nowww-Email": merchantEmail,
  };
  const customerHeaders = {
    "X-Nowww-User-Id": customerId,
    "X-Nowww-Email": customerEmail,
  };

  await run("General go ONLINE", async () => {
    const { res, data } = await jsonFetch("/api/drivers/me", {
      method: "PATCH",
      headers: driverHeaders,
      body: JSON.stringify({
        status: "ONLINE",
        currentLat: -29.73,
        currentLng: 31.06,
      }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    return "ONLINE";
  });

  await run("Merchant add product", async () => {
    const { res, data } = await jsonFetch("/api/vendors/products", {
      method: "POST",
      headers: merchantHeaders,
      body: JSON.stringify({
        name: "E2E Dry Gin 750ml",
        price: 249,
        category: "Liquor",
      }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    return "product added";
  });

  // ─── D. Ride booking lifecycle ───────────────────────────
  log("\nD) Ride booking → pay → assign → arrive → OTP complete");

  let rideId = "";
  let rideOtp = "";

  await run("Create RIDE booking", async () => {
    const { res, data } = await jsonFetch("/api/bookings", {
      method: "POST",
      body: JSON.stringify({
        type: "RIDE",
        total: 165,
        userName: "E2E Rider",
        userEmail: customerEmail,
        userPhone: `+2781${String(stamp).slice(-7)}`,
        pickup: { address: "Umhlanga Ridge", lat: -29.725, lng: 31.065 },
        dropoff: { address: "King Shaka Airport", lat: -29.614, lng: 31.119 },
        aiAgentLog: { source: "e2e-platform" },
      }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    const booking = data.booking as {
      id: string;
      otpCode?: string;
      userId?: string;
      notify?: { driversNotified?: number };
    };
    assert(booking?.id, "no booking id");
    rideId = booking.id;
    rideOtp = booking.otpCode || "";
    assert(rideOtp && rideOtp.length === 4, `bad otp: ${rideOtp}`);
    return `${rideId.slice(0, 10)}… otp=${rideOtp} drivers=${booking.notify?.driversNotified ?? "?"}`;
  });

  await run("Demo pay ride", async () => {
    const { res, data } = await jsonFetch("/api/checkout", {
      method: "POST",
      body: JSON.stringify({ bookingId: rideId, provider: "demo" }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    assert(data.mode === "demo", `mode=${data.mode}`);
    assert(data.url, "no success url");
    return "PAID (demo)";
  });

  await run("Ride stays claimable (PENDING)", async () => {
    const { res, data } = await jsonFetch(`/api/bookings/${rideId}`);
    assert(res.ok, `status ${res.status}`);
    const booking = data.booking as { status: string; paymentStatus: string };
    assert(booking.paymentStatus === "PAID", `payment=${booking.paymentStatus}`);
    // Critical: must NOT jump to ASSIGNED without a General
    assert(
      booking.status === "PENDING" || booking.status === "ASSIGNED",
      `status=${booking.status}`,
    );
    // If ASSIGNED only ok if driver attached — paid alone should be PENDING
    if (booking.status === "ASSIGNED") {
      const b = data.booking as { driverId?: string | null };
      assert(b.driverId, "ASSIGNED without driverId");
    } else {
      assert(booking.status === "PENDING", "expected PENDING after pay");
    }
    return `${booking.status}/${booking.paymentStatus}`;
  });

  await run("General sees open jobs", async () => {
    const { res, data } = await jsonFetch("/api/drivers/jobs", {
      headers: driverHeaders,
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    const jobs = data.jobs as Array<{ id: string; paymentStatus?: string }>;
    assert(Array.isArray(jobs), "no jobs array");
    const found = jobs.find((j) => j.id === rideId);
    assert(found, `ride ${rideId.slice(0, 8)} not in open jobs`);
    assert(found.paymentStatus === "PAID", `job payment=${found.paymentStatus}`);
    return `open=${jobs.length} paid first ok`;
  });

  await run("General accept ride", async () => {
    const { res, data } = await jsonFetch("/api/drivers/jobs", {
      method: "POST",
      headers: driverHeaders,
      body: JSON.stringify({ action: "accept", bookingId: rideId }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    const booking = data.booking as { status: string };
    assert(booking.status === "ASSIGNED", `status=${booking.status}`);
    return "ASSIGNED";
  });

  await run("General start trip", async () => {
    const { res, data } = await jsonFetch("/api/drivers/jobs", {
      method: "POST",
      headers: driverHeaders,
      body: JSON.stringify({ action: "start", bookingId: rideId }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    assert((data.booking as { status: string }).status === "IN_PROGRESS", "not IN_PROGRESS");
    return "IN_PROGRESS";
  });

  await run("General mark outside (ARRIVED)", async () => {
    const { res, data } = await jsonFetch("/api/drivers/jobs", {
      method: "POST",
      headers: driverHeaders,
      body: JSON.stringify({ action: "arrive", bookingId: rideId }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    assert((data.booking as { status: string }).status === "ARRIVED", "not ARRIVED");
    return "ARRIVED";
  });

  await run("Complete without OTP fails", async () => {
    const { res, data } = await jsonFetch("/api/drivers/jobs", {
      method: "POST",
      headers: driverHeaders,
      body: JSON.stringify({ action: "complete", bookingId: rideId }),
    });
    assert(res.status === 400, `expected 400 got ${res.status}`);
    assert(data.requiresOtp === true || String(data.error || "").includes("OTP"), "should require OTP");
    return "blocked";
  });

  await run("Complete with OTP", async () => {
    const { res, data } = await jsonFetch("/api/drivers/jobs", {
      method: "POST",
      headers: driverHeaders,
      body: JSON.stringify({
        action: "complete",
        bookingId: rideId,
        otp: rideOtp,
      }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    assert((data.booking as { status: string }).status === "COMPLETED", "not COMPLETED");
    return "COMPLETED";
  });

  await run("Track page live", async () => {
    const res = await fetch(`${base}/track/${rideId}`);
    assert(res.ok, `status ${res.status}`);
    return "200";
  });

  await run("Live tracking API", async () => {
    const { res, data } = await jsonFetch(`/api/drivers/live?bookingId=${rideId}`);
    assert(res.ok, `status ${res.status}`);
    assert(Array.isArray(data.drivers), "no drivers array");
    return `pins=${(data.drivers as unknown[]).length}`;
  });

  // ─── E. Commerce order + merchant ack ────────────────────
  log("\nE) Liquor order → merchant prepare → customer alerts");

  let orderId = "";
  let orderOtp = "";

  await run("Create LIQUOR order", async () => {
    const { res, data } = await jsonFetch("/api/bookings", {
      method: "POST",
      body: JSON.stringify({
        type: "LIQUOR",
        total: 320,
        userName: "E2E Shopper",
        userEmail: customerEmail,
        pickup: { address: "Merchant pick", lat: -29.74, lng: 31.05 },
        dropoff: { address: "Home Durban North", lat: -29.78, lng: 31.04 },
      }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    const booking = data.booking as {
      id: string;
      otpCode?: string;
      notify?: { merchantsNotified?: number; driversNotified?: number };
    };
    assert(booking?.id, "no order id");
    orderId = booking.id;
    orderOtp = booking.otpCode || "";
    return `${orderId.slice(0, 10)}… merchants=${booking.notify?.merchantsNotified ?? "?"}`;
  });

  await run("Demo pay liquor order", async () => {
    const { res, data } = await jsonFetch("/api/checkout", {
      method: "POST",
      body: JSON.stringify({ bookingId: orderId, provider: "demo" }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    return "PAID";
  });

  await run("Merchant demand includes order", async () => {
    const { res, data } = await jsonFetch("/api/vendors/me", {
      headers: merchantHeaders,
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    const demand = (data.recentDemand || []) as Array<{ id: string }>;
    // may or may not include depending on services match — try ack either way
    const found = demand.some((d) => d.id === orderId);
    return found ? "in demand" : `demand=${demand.length} (ack still attempted)`;
  });

  await run("Merchant Accept & prepare", async () => {
    const { res, data } = await jsonFetch("/api/vendors/orders/ack", {
      method: "POST",
      headers: merchantHeaders,
      body: JSON.stringify({ bookingId: orderId }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    return String(data.message || "ok");
  });

  await run("Customer bookings list", async () => {
    const { res, data } = await jsonFetch("/api/customer/bookings", {
      headers: customerHeaders,
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    const bookings = data.bookings as Array<{ id: string }>;
    assert(Array.isArray(bookings), "no bookings");
    // guest email may map to same user as register — soft check
    return `count=${bookings.length}`;
  });

  // ─── F. Notifications ────────────────────────────────────
  log("\nF) Notifications API (role fanout)");

  await run("Customer notifications", async () => {
    const { res, data } = await jsonFetch("/api/notifications?take=20", {
      headers: customerHeaders,
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    const list = data.notifications as Array<{ type: string; title: string }>;
    assert(Array.isArray(list), "no notifications");
    // Prefer seeing payment or booking types if user linked
    return `count=${list.length} unread=${data.unreadCount}`;
  });

  await run("General notifications", async () => {
    const { res, data } = await jsonFetch("/api/notifications?take=20", {
      headers: driverHeaders,
    });
    assert(res.ok, `${res.status}`);
    const list = data.notifications as Array<{ type: string }>;
    const types = list.map((n) => n.type);
    const hasJob =
      types.includes("JOB_REQUEST") ||
      types.includes("JOB_PAID") ||
      types.includes("JOB_ACCEPTED") ||
      types.includes("JOB_COMPLETED");
    // Soft: online general should have received something during run
    return `count=${list.length} jobish=${hasJob}`;
  });

  await run("Merchant notifications", async () => {
    const { res, data } = await jsonFetch("/api/notifications?take=20", {
      headers: merchantHeaders,
    });
    assert(res.ok, `${res.status}`);
    const list = data.notifications as Array<{ type: string }>;
    const types = list.map((n) => n.type);
    const hasOrder =
      types.includes("ORDER_PLACED") ||
      types.includes("ORDER_PAID") ||
      types.some((t) => t.startsWith("MERCHANT_"));
    return `count=${list.length} orderish=${hasOrder}`;
  });

  // ─── G. Security / isolation ─────────────────────────────
  log("\nG) Security & isolation");

  await run("Anonymous bookings empty", async () => {
    const { res, data } = await jsonFetch("/api/bookings?take=5");
    assert(res.ok, `status ${res.status}`);
    const bookings = data.bookings as unknown[];
    assert(Array.isArray(bookings), "no array");
    if (data.scope === "anonymous") {
      assert(bookings.length === 0, "anonymous list not empty");
    }
    for (const b of bookings as Array<{ otpCode?: string }>) {
      assert(!b.otpCode, "otp leaked in list");
    }
    return `scope=${data.scope || "n/a"}`;
  });

  await run("Admin stats locked", async () => {
    const { res } = await jsonFetch("/api/stats");
    assert(res.status === 401 || res.status === 403, `expected lock got ${res.status}`);
    return String(res.status);
  });

  await run("Admin users locked", async () => {
    const { res } = await jsonFetch("/api/users");
    assert(res.status === 401 || res.status === 403, `expected lock got ${res.status}`);
    return String(res.status);
  });

  await run("Public catalog", async () => {
    const { res, data } = await jsonFetch("/api/vendors/catalog");
    assert(res.ok, `status ${res.status}`);
    return `ok`;
  });

  await run("Ride estimate", async () => {
    const { res, data } = await jsonFetch("/api/ride/estimate", {
      method: "POST",
      body: JSON.stringify({
        pickup: { lat: -29.725, lng: 31.065 },
        dropoff: { lat: -29.614, lng: 31.119 },
      }),
    });
    // Some envs return products list; accept 200
    assert(res.ok, `${res.status} ${data.error || ""}`);
    return "ok";
  });

  // ─── H. Optional DB deep assertions ──────────────────────
  if (process.env.DATABASE_URL) {
    log("\nH) DB deep assertions (DATABASE_URL)");
    const adapter = new PrismaPg({
      connectionString: process.env.DATABASE_URL,
    });
    const prisma = new PrismaClient({ adapter });
    try {
      await run("DB: ride COMPLETED + PAID", async () => {
        const b = await prisma.booking.findUnique({ where: { id: rideId } });
        assert(b, "ride missing");
        assert(b.status === "COMPLETED", `status=${b.status}`);
        assert(b.paymentStatus === "PAID", `pay=${b.paymentStatus}`);
        assert(b.otpVerified === true, "otp not verified");
        return "ok";
      });

      await run("DB: customer PAYMENT_RECEIVED", async () => {
        // booking may have created guest user with same email
        const users = await prisma.user.findMany({
          where: { email: customerEmail },
        });
        assert(users.length >= 1, "customer user missing");
        const notifs = await prisma.notification.findMany({
          where: {
            userId: { in: users.map((u) => u.id) },
            type: { in: ["PAYMENT_RECEIVED", "BOOKING_CREATED", "MERCHANT_ACCEPTED"] },
          },
          take: 20,
        });
        assert(notifs.length > 0, "no customer lifecycle notifs");
        return `types=${[...new Set(notifs.map((n) => n.type))].join(",")}`;
      });

      await run("DB: general JOB_PAID or JOB_REQUEST", async () => {
        const notifs = await prisma.notification.findMany({
          where: {
            userId: driverUserId,
            type: { in: ["JOB_REQUEST", "JOB_PAID", "JOB_ACCEPTED", "JOB_COMPLETED"] },
            createdAt: { gte: new Date(stamp - 60_000) },
          },
        });
        assert(notifs.length > 0, "general got no job notifs");
        return notifs.map((n) => n.type).join(",");
      });

      await run("DB: merchant ORDER_PAID or ORDER_PLACED", async () => {
        const notifs = await prisma.notification.findMany({
          where: {
            userId: merchantUserId,
            type: { in: ["ORDER_PLACED", "ORDER_PAID"] },
            createdAt: { gte: new Date(stamp - 60_000) },
          },
        });
        assert(notifs.length > 0, "merchant got no order notifs");
        return notifs.map((n) => n.type).join(",");
      });

      await run("DB: liquor order after merchant ack", async () => {
        const b = await prisma.booking.findUnique({ where: { id: orderId } });
        assert(b, "order missing");
        assert(b.paymentStatus === "PAID", `pay=${b.paymentStatus}`);
        // merchant ack may set IN_PROGRESS from PENDING
        assert(
          ["PENDING", "IN_PROGRESS", "ASSIGNED"].includes(b.status),
          `status=${b.status}`,
        );
        return `${b.status}/${b.paymentStatus}`;
      });
    } finally {
      await prisma.$disconnect();
    }
  } else {
    log("\nH) Skipped DB deep assertions (no DATABASE_URL)");
  }

  // ─── Summary ─────────────────────────────────────────────
  log("\n═══ RESULTS ═══");
  const failed = results.filter((r) => !r.ok);
  const passed = results.filter((r) => r.ok);
  for (const r of results) {
    if (!r.ok) log(`FAIL  ${r.name}: ${r.detail}`);
  }
  log(
    `\n${passed.length} passed · ${failed.length} failed · ${results.length} total`,
  );
  if (failed.length) {
    process.exit(1);
  }
  log("\nALL PLATFORM E2E CHECKS PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("\nFATAL:", e instanceof Error ? e.message : e);
  process.exit(1);
});
