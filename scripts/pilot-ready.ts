/**
 * Pilot readiness gate — scores production against soft-pilot criteria.
 *
 * Usage:
 *   SMOKE_BASE_URL=https://nowww-enterprise.vercel.app npx tsx scripts/pilot-ready.ts
 *
 * Exit 0 = soft pilot GO
 * Exit 1 = blocking gaps remain
 */
import "dotenv/config";
// Fixture writers must be explicitly enabled against an isolated test environment.
if (process.env.ALLOW_MOCK_DATA !== "true" || process.env.NODE_ENV === "production") {
  throw new Error("Mock data is disabled. Use an isolated test environment with ALLOW_MOCK_DATA=true.");
}

import { fixtureBaseUrl, assertFixtureDatabase } from "./fixture-target";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

// The destination is vetted separately from the intent: ALLOW_MOCK_DATA says
// fabricated data is wanted, these say where it is allowed to go.
const base = fixtureBaseUrl();
assertFixtureDatabase();

type Gate = {
  id: string;
  category: "blocker" | "pilot" | "nice";
  title: string;
  ok: boolean;
  detail: string;
};

const gates: Gate[] = [];

function gate(
  id: string,
  category: Gate["category"],
  title: string,
  ok: boolean,
  detail: string,
) {
  gates.push({ id, category, title, ok, detail });
  const mark = ok ? "✓" : category === "blocker" ? "✗ BLOCK" : "○";
  console.log(`  ${mark} [${category}] ${title} — ${detail}`);
}

async function json(path: string, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers as Record<string, string>),
    },
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    /* empty */
  }
  return { res, data };
}

async function main() {
  const stamp = Date.now();
  console.log(`\n═══ nowww PILOT READINESS ═══`);
  console.log(`base: ${base}`);
  console.log(`time: ${new Date().toISOString()}\n`);

  // ── Health / enterprise ──────────────────────────────────
  console.log("1) Production health & enterprise lock");
  const { res: hRes, data: health } = await json("/api/health");
  const ent = (health.enterprise || {}) as Record<string, unknown>;
  const flags = (health.integrations || {}) as Record<string, boolean>;
  const live = (ent.liveNotifications || {}) as Record<string, unknown>;
  const gaps = (ent.gaps as string[]) || [];
  gate(
    "health.http",
    "blocker",
    "Health endpoint reachable",
    hRes.ok,
    `status ${hRes.status}`,
  );
  gate(
    "health.db",
    "blocker",
    "Postgres reachable",
    health.db === "up",
    String(health.db),
  );
  // Derived from blocking configuration, not hardcoded. It used to be a
  // constant false, which made this blocker permanently red and therefore
  // something a person learns to scroll past.
  const blocking: string[] = Array.isArray(ent.blocking) ? ent.blocking : [];
  gate(
    "health.ready",
    "blocker",
    "Nothing blocking is misconfigured",
    ent.ready === true,
    blocking.join(" | ") || `ready=${ent.ready}`,
  );
  // Said separately, because a clean configuration is not a verified release and
  // this tool must not be read as claiming it is.
  gate(
    "health.verified",
    "nice",
    "The release has been verified, not merely configured",
    ent.readinessStatus === "VERIFIED",
    `readinessStatus=${String(ent.readinessStatus)} — run verify:onboarding and verify:lifecycle against a real database`,
  );
  gate(
    "health.admin_lock",
    "blocker",
    "Admin locked in production",
    ent.adminLocked === true,
    `adminLocked=${ent.adminLocked}`,
  );
  gate(
    "health.payments",
    "blocker",
    "Selected payments configured",
    ent.paymentsConfigured === true && ent.paymentWebhookConfigured === true,
    `provider=${ent.paymentProvider} configured=${ent.paymentsConfigured} webhook=${ent.paymentWebhookConfigured}`,
  );
  gate(
    "health.supabase",
    "pilot",
    "Supabase auth configured",
    flags.supabase === true,
    `supabase=${flags.supabase}`,
  );
  gate(
    "health.mapbox",
    "pilot",
    "Mapbox live maps",
    flags.mapbox === true,
    `mapbox=${flags.mapbox}`,
  );
  gate(
    "health.ai",
    "pilot",
    "Vertex AI suggestions",
    flags.ai === true,
    `ai=${flags.ai}`,
  );
  gate(
    "health.live_notify",
    "blocker",
    "Live notification stack declared",
    live.inAppPolling === true &&
      live.toastFanout === true &&
      live.paymentAlerts === true &&
      live.merchantAck === true,
    JSON.stringify({
      poll: live.inAppPolling,
      toast: live.toastFanout,
      pay: live.paymentAlerts,
      ack: live.merchantAck,
    }),
  );
  gate(
    "health.no_ozow",
    "pilot",
    "Ozow fully retired",
    ent.ozowConfigured === undefined &&
      !gaps.some((g) => /ozow/i.test(g)),
    "no ozow surface",
  );
  gate(
    "health.gaps",
    "nice",
    "Nothing even advisory is outstanding",
    gaps.length === 0,
    gaps.join(" | ") || "none",
  );

  // ── Critical pages ───────────────────────────────────────
  console.log("\n2) Pilot entry surfaces");
  const surfaces = [
    ["/", "Home"],
    ["/join", "Join portals"],
    ["/onboard/customer", "Customer onboard"],
    ["/onboard/driver", "General onboard"],
    ["/onboard/merchant", "Merchant onboard"],
    ["/ride", "Ride"],
    ["/order", "Order"],
    ["/agent", "Noah"],
    ["/tech-brief", "Tech brief"],
    ["/auth/sign-in", "Sign in"],
  ] as const;

  for (const [path, label] of surfaces) {
    const res = await fetch(`${base}${path}`, { redirect: "manual" });
    gate(
      `page${path}`,
      path === "/join" || path.startsWith("/onboard") ? "blocker" : "pilot",
      label,
      res.status === 200 || res.status === 307 || res.status === 302,
      String(res.status),
    );
  }

  // ── Auth isolation ───────────────────────────────────────
  console.log("\n3) Security gates");
  {
    const { res } = await json("/api/stats");
    gate(
      "sec.stats",
      "blocker",
      "Admin stats require auth",
      res.status === 401 || res.status === 403,
      String(res.status),
    );
  }
  {
    const { res } = await json("/api/users");
    gate(
      "sec.users",
      "blocker",
      "Admin users require auth",
      res.status === 401 || res.status === 403,
      String(res.status),
    );
  }
  {
    const { res, data } = await json("/api/bookings?take=3");
    const bookings = (data.bookings as unknown[]) || [];
    const leaked = bookings.some(
      (b) => b && typeof b === "object" && "otpCode" in (b as object) && (b as { otpCode?: string }).otpCode,
    );
    gate(
      "sec.anon_bookings",
      "blocker",
      "Anonymous bookings isolated",
      res.ok && (data.scope === "anonymous" ? bookings.length === 0 : true) && !leaked,
      `scope=${data.scope} n=${bookings.length} otpLeak=${leaked}`,
    );
  }
  {
    const { res, data } = await json("/api/checkout");
    const available = (data.available as string[]) || [];
    gate(
      "pay.providers",
      "blocker",
      "Checkout provider configured",
      res.ok && (available.includes("paystack") || available.includes("stripe")) && !available.includes("ozow"),
      available.join(","),
    );
  }

  // ── Live happy path (mini) ───────────────────────────────
  console.log("\n4) Mini happy path (register → book → pay → claim → OTP)");
  const email = `pilot.verify+${stamp}@nowww.local`;
  const driverEmail = `pilot.general+${stamp}@nowww.local`;
  let customerId = "";
  let driverId = "";
  let bookingId = "";
  let otp = "";

  {
    const { res, data } = await json("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Pilot Customer",
        email,
        phone: `+2781${String(stamp).slice(-7)}`,
        role: "USER",
        city: "Durban",
      }),
    });
    customerId = (data.user as { id?: string })?.id || "";
    gate(
      "flow.register_customer",
      "blocker",
      "Register customer",
      res.ok && Boolean(customerId),
      res.ok ? customerId.slice(0, 10) : String(data.error || res.status),
    );
  }

  {
    const { res, data } = await json("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Pilot General",
        email: driverEmail,
        phone: `+2782${String(stamp).slice(-7)}`,
        role: "DRIVER",
        city: "Durban",
        vehicle: "Pilot Verify ND 1",
      }),
    });
    driverId = (data.user as { id?: string })?.id || "";
    gate(
      "flow.register_general",
      "blocker",
      "Register General",
      res.ok && Boolean(driverId),
      res.ok ? driverId.slice(0, 10) : String(data.error || res.status),
    );
  }

  if (driverId) {
    const { res } = await json("/api/drivers/me", {
      method: "PATCH",
      headers: {
        "X-Nowww-User-Id": driverId,
        "X-Nowww-Email": driverEmail,
      },
      body: JSON.stringify({
        status: "ONLINE",
        currentLat: -29.73,
        currentLng: 31.06,
      }),
    });
    gate(
      "flow.online",
      "blocker",
      "General can go ONLINE",
      res.ok,
      String(res.status),
    );
  }

  {
    const { res, data } = await json("/api/bookings", {
      method: "POST",
      body: JSON.stringify({
        type: "RIDE",
        total: 120,
        userName: "Pilot Rider",
        userEmail: email,
        pickup: { address: "Scottburgh", lat: -30.286, lng: 30.753 },
        dropoff: { address: "Port Shepstone", lat: -30.741, lng: 30.455 },
      }),
    });
    const b = data.booking as { id?: string; otpCode?: string };
    bookingId = b?.id || "";
    otp = b?.otpCode || "";
    gate(
      "flow.book",
      "blocker",
      "Create ride with OTP",
      res.ok && Boolean(bookingId) && otp.length === 4,
      res.ok ? `${bookingId.slice(0, 10)} otp=${otp}` : String(data.error || res.status),
    );
  }

  if (bookingId) {
    const { res, data } = await json("/api/checkout", {
      method: "POST",
      body: JSON.stringify({ bookingId, provider: "demo" }),
    });
    gate(
      "flow.pay",
      "blocker",
      "Demo payment settles",
      res.ok && data.mode === "demo",
      String(data.mode || data.error || res.status),
    );

    const { res: br, data: bd } = await json(`/api/bookings/${bookingId}`);
    const booking = bd.booking as {
      status?: string;
      paymentStatus?: string;
      driverId?: string | null;
    };
    gate(
      "flow.pay_claimable",
      "blocker",
      "Paid ride stays claimable (PENDING)",
      br.ok &&
        booking.paymentStatus === "PAID" &&
        booking.status === "PENDING" &&
        !booking.driverId,
      `${booking.status}/${booking.paymentStatus}`,
    );
  }

  if (bookingId && driverId) {
    const headers = {
      "X-Nowww-User-Id": driverId,
      "X-Nowww-Email": driverEmail,
    };
    const accept = await json("/api/drivers/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "accept", bookingId }),
    });
    gate(
      "flow.accept",
      "blocker",
      "General accepts job",
      accept.res.ok,
      String(
        (accept.data.booking as { status?: string })?.status ||
          accept.data.error ||
          accept.res.status,
      ),
    );

    await json("/api/drivers/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "start", bookingId }),
    });
    await json("/api/drivers/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "arrive", bookingId }),
    });

    const bad = await json("/api/drivers/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "complete", bookingId }),
    });
    gate(
      "flow.otp_gate",
      "blocker",
      "OTP required to complete",
      bad.res.status === 400,
      String(bad.res.status),
    );

    const ok = await json("/api/drivers/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "complete", bookingId, otp }),
    });
    gate(
      "flow.complete",
      "blocker",
      "OTP complete → COMPLETED",
      ok.res.ok &&
        (ok.data.booking as { status?: string })?.status === "COMPLETED",
      String(
        (ok.data.booking as { status?: string })?.status ||
          ok.data.error ||
          ok.res.status,
      ),
    );
  }

  // ── Merchant commerce path ───────────────────────────────
  console.log("\n5) Merchant commerce path");
  const merchEmail = `pilot.store+${stamp}@nowww.local`;
  let merchId = "";
  {
    const { res, data } = await json("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Pilot Store",
        email: merchEmail,
        phone: `+2783${String(stamp).slice(-7)}`,
        role: "VENDOR",
        businessName: `Pilot Liquor ${stamp}`,
        services: ["LIQUOR", "GROCERY"],
        city: "Port Shepstone",
      }),
    });
    merchId = (data.user as { id?: string })?.id || "";
    gate(
      "merch.register",
      "blocker",
      "Register merchant",
      res.ok && Boolean(merchId),
      res.ok ? merchId.slice(0, 10) : String(data.error || res.status),
    );
  }

  let orderId = "";
  {
    const { res, data } = await json("/api/bookings", {
      method: "POST",
      body: JSON.stringify({
        type: "LIQUOR",
        total: 280,
        userName: "Pilot Shopper",
        userEmail: email,
        dropoff: { address: "Margate", lat: -30.86, lng: 30.37 },
      }),
    });
    orderId = (data.booking as { id?: string })?.id || "";
    const notify = (data.booking as { notify?: { merchantsNotified?: number } })
      ?.notify;
    gate(
      "merch.order",
      "blocker",
      "Liquor order + merchant fanout",
      res.ok && Boolean(orderId),
      res.ok
        ? `id=${orderId.slice(0, 10)} merchants=${notify?.merchantsNotified ?? "?"}`
        : String(data.error || res.status),
    );
  }

  if (orderId) {
    await json("/api/checkout", {
      method: "POST",
      body: JSON.stringify({ bookingId: orderId, provider: "demo" }),
    });
  }

  if (orderId && merchId) {
    const { res, data } = await json("/api/vendors/orders/ack", {
      method: "POST",
      headers: {
        "X-Nowww-User-Id": merchId,
        "X-Nowww-Email": merchEmail,
      },
      body: JSON.stringify({ bookingId: orderId }),
    });
    gate(
      "merch.ack",
      "blocker",
      "Merchant Accept & prepare",
      res.ok,
      String(data.message || data.error || res.status),
    );
  }

  // ── Notifications ────────────────────────────────────────
  console.log("\n6) Live notifications fanout");
  if (customerId) {
    const { res, data } = await json("/api/notifications?take=15", {
      headers: { "X-Nowww-User-Id": customerId, "X-Nowww-Email": email },
    });
    const list = (data.notifications as Array<{ type: string }>) || [];
    const types = new Set(list.map((n) => n.type));
    gate(
      "notify.customer",
      "blocker",
      "Customer receives live alerts",
      res.ok && list.length > 0,
      `n=${list.length} types=${[...types].slice(0, 6).join(",")}`,
    );
  }
  if (driverId) {
    const { res, data } = await json("/api/notifications?take=15", {
      headers: {
        "X-Nowww-User-Id": driverId,
        "X-Nowww-Email": driverEmail,
      },
    });
    const list = (data.notifications as Array<{ type: string }>) || [];
    const jobish = list.some((n) =>
      ["JOB_REQUEST", "JOB_PAID", "JOB_ACCEPTED", "JOB_COMPLETED"].includes(
        n.type,
      ),
    );
    gate(
      "notify.general",
      "blocker",
      "General receives job alerts",
      res.ok && jobish,
      `n=${list.length} jobish=${jobish}`,
    );
  }
  if (merchId) {
    const { res, data } = await json("/api/notifications?take=15", {
      headers: {
        "X-Nowww-User-Id": merchId,
        "X-Nowww-Email": merchEmail,
      },
    });
    const list = (data.notifications as Array<{ type: string }>) || [];
    const orderish = list.some(
      (n) =>
        n.type === "ORDER_PLACED" ||
        n.type === "ORDER_PAID" ||
        n.type.startsWith("MERCHANT_"),
    );
    gate(
      "notify.merchant",
      "blocker",
      "Merchant receives order alerts",
      res.ok && orderish,
      `n=${list.length} orderish=${orderish}`,
    );
  }

  // ── DB optional ──────────────────────────────────────────
  if (process.env.DATABASE_URL && bookingId) {
    console.log("\n7) Database integrity");
    const adapter = new PrismaPg({
      connectionString: process.env.DATABASE_URL,
    });
    const prisma = new PrismaClient({ adapter });
    try {
      const b = await prisma.booking.findUnique({ where: { id: bookingId } });
      gate(
        "db.ride",
        "blocker",
        "DB ride COMPLETED + PAID + OTP verified",
        Boolean(
          b &&
            b.status === "COMPLETED" &&
            b.paymentStatus === "PAID" &&
            b.otpVerified,
        ),
        b
          ? `${b.status}/${b.paymentStatus}/otp=${b.otpVerified}`
          : "missing",
      );
      if (orderId) {
        const o = await prisma.booking.findUnique({ where: { id: orderId } });
        gate(
          "db.order",
          "pilot",
          "DB liquor order paid",
          Boolean(o && o.paymentStatus === "PAID"),
          o ? `${o.status}/${o.paymentStatus}` : "missing",
        );
      }
      const onlineDrivers = await prisma.driver.count({
        where: { status: { in: ["ONLINE", "BUSY"] } },
      });
      const vendors = await prisma.vendor.count();
      gate(
        "db.network",
        "pilot",
        "Network has Generals / vendors",
        onlineDrivers >= 0 && vendors >= 1,
        `drivers_activeish=${onlineDrivers} vendors=${vendors}`,
      );

      /**
       * Onboarding and payouts, which this gate did not know existed.
       *
       * It had 33 gates covering the customer, driver and merchant journeys,
       * payments, notifications and security -- and none about documents or
       * money going out. Passing it therefore said nothing about the thing
       * being launched.
       */
      const approvedNeedingDocuments = await prisma.driver.count({
        where: { approvalStatus: "APPROVED", user: { documents: { none: { kind: "id" } } } },
      });
      gate(
        "docs.approved_have_evidence",
        "pilot",
        "No approved General was let through with no identity document",
        approvedNeedingDocuments === 0,
        `${approvedNeedingDocuments} approved without an uploaded ID`,
      );

      // An override is legitimate and deliberate, and it must never be silent.
      // This surfaces the count so a pilot is not quietly running on them.
      const overridden = await prisma.driver.count({
        where: { approvalNote: { startsWith: "APPROVED WITHOUT DOCUMENTS" } },
      });
      gate(
        "docs.overrides_visible",
        "nice",
        "No approval was pushed through without documents",
        overridden === 0,
        `${overridden} approved with a recorded override`,
      );

      // A transfer nobody resolved holds a merchant's money and cannot be sent
      // again. The sweep chases these; a backlog means the sweep is not running.
      const stuckPayouts = await prisma.payout.count({
        where: { status: "PENDING", createdAt: { lt: new Date(Date.now() - 60 * 60_000) } },
      });
      gate(
        "payouts.none_stuck",
        "blocker",
        "No payout has been in flight for over an hour",
        stuckPayouts === 0,
        `${stuckPayouts} pending for more than an hour — the recovery sweep may not be running`,
      );
    } finally {
      await prisma.$disconnect();
    }
  } else {
    console.log("\n7) Database integrity skipped (no DATABASE_URL)");
  }

  // ── Score ────────────────────────────────────────────────
  console.log("\n═══ PILOT SCORECARD ═══\n");

  const blockers = gates.filter((g) => g.category === "blocker");
  const pilot = gates.filter((g) => g.category === "pilot");
  const nice = gates.filter((g) => g.category === "nice");

  const bPass = blockers.filter((g) => g.ok).length;
  const pPass = pilot.filter((g) => g.ok).length;
  const nPass = nice.filter((g) => g.ok).length;

  const bFail = blockers.filter((g) => !g.ok);
  const pFail = pilot.filter((g) => !g.ok);

  console.log(
    `Blockers:  ${bPass}/${blockers.length}  ${bFail.length ? "← MUST FIX" : "GO"}`,
  );
  console.log(`Pilot:     ${pPass}/${pilot.length}`);
  console.log(`Nice:      ${nPass}/${nice.length}`);

  if (bFail.length) {
    console.log("\nBlocking failures:");
    for (const g of bFail) console.log(`  ✗ ${g.title}: ${g.detail}`);
  }
  if (pFail.length) {
    console.log("\nPilot gaps (non-blocking for closed cohort):");
    for (const g of pFail) console.log(`  ○ ${g.title}: ${g.detail}`);
  }

  const softPilotGo = bFail.length === 0;
  const openCommunityGo = softPilotGo && pFail.length === 0 && gaps.length === 0;

  console.log("\n─── VERDICT ───");
  if (softPilotGo) {
    console.log("SOFT PILOT: READY ✓");
    console.log(
      "Closed cohort OK: recruited Generals, partner stores, invited customers.",
    );
    console.log(
      "Ops: /join onboard · live in-app alerts · Stripe cards · OTP handover · admin locked.",
    );
  } else {
    console.log("SOFT PILOT: NOT READY ✗");
  }

  console.log(
    openCommunityGo
      ? "OPEN COMMUNITY: READY ✓"
      : "OPEN COMMUNITY: NOT YET — needs SMS/FCM, formal KYC/doc approval queue, optional legal pages.",
  );

  console.log(`\nKnown residual gaps from /api/health:`);
  for (const g of gaps.length ? gaps : ["(none critical)"]) {
    console.log(`  · ${g}`);
  }

  console.log(`
Pilot SOP (closed cohort):
  1. Invite 5–15 merchants → /onboard/merchant
  2. Recruit 10–25 Generals → /onboard/driver → Go online
  3. Soft-launch customers → /join or /agent (Noah)
  4. Ops desk watches /admin (ADMIN_EMAILS only)
  5. Use WhatsApp/phone backup while SMS/FCM not live
  6. Liquor/cannabis: age-gate + licence checklist (attestations)
`);

  process.exit(softPilotGo ? 0 : 1);
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
