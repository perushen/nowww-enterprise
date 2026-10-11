/**
 * Platform smoke checks against a running server.
 *
 * This script used to fabricate priced orders and drive them through the whole
 * lifecycle. It cannot any more, and should not: an order is now created from a
 * server-priced signed quote, which needs a real road route and a real payment.
 * A script that could still do it would be a script that could still be wrong
 * about what customers are charged.
 *
 * So this checks what can honestly be checked without inventing money:
 * surfaces respond, retired routes stay gone, the fabrication paths refuse, and
 * the locked things are locked. The transactional lifecycle is covered by the
 * isolated suites (`npx tsx --test tests/*.mts`) and, for real, by
 * docs/archive/PILOT_DRY_RUN.md.
 *
 * Usage:
 *   npx tsx scripts/e2e-platform.ts                  # localhost:3000
 *   SMOKE_BASE_URL=http://127.0.0.1:3109 npx tsx scripts/e2e-platform.ts
 */
import "dotenv/config";
import { fixtureBaseUrl } from "./fixture-target";

// The destination is vetted separately from any intent flag: production is
// refused outright, and anywhere remote needs a deliberate second decision.
const base = fixtureBaseUrl();

type Result = { name: string; ok: boolean; detail?: string; ms?: number };
const results: Result[] = [];

function log(msg: string) {
  console.log(msg);
}

async function run(name: string, fn: () => Promise<string | void>) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: detail || undefined, ms: Date.now() - t0 });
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

async function jsonFetch(path: string, init?: RequestInit & { headers?: Record<string, string> }) {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { _raw: text.slice(0, 200) };
  }
  return { res, data, text };
}

async function main() {
  log(`\n═══ nowww platform smoke ═══`);
  log(`base: ${base}\n`);

  log("A) Health and configuration");

  await run("GET /api/health", async () => {
    const { res, data } = await jsonFetch("/api/health");
    assert(res.ok, `status ${res.status}`);
    assert(data.db === "up", `db=${data.db}`);
    const ent = data.enterprise as Record<string, unknown> | undefined;
    assert(ent, "health must publish its configuration assessment");
    // ready means configuration cleanliness, not certified release readiness.
    // Both legitimate configuration states remain explicitly unverified.
    assert(["BLOCKED", "CONFIG_CLEAN_UNVERIFIED"].includes(String(ent?.readinessStatus)), "health must distinguish configuration from release certification");
    assert(ent?.ready === (ent.readinessStatus === "CONFIG_CLEAN_UNVERIFIED"), "health configuration status must be consistent");
    assert(ent?.adminLocked === true, "admin should be locked");
    const gaps = (ent?.gaps as string[]) || [];
    return `db up · ${gaps.length} gap${gaps.length === 1 ? "" : "s"} reported`;
  });

  await run("Health reports the pilot limits in force", async () => {
    const { data } = await jsonFetch("/api/health");
    const pilot = data.pilot as Record<string, unknown> | undefined;
    assert(pilot, "no pilot config reported");
    for (const key of ["offerTtlSeconds", "dispatchMaxSeconds", "dispatchRadiusKm"]) {
      assert(typeof pilot[key] === "number", `missing ${key}`);
    }
    return `offer ${pilot.offerTtlSeconds}s · dispatch ${pilot.dispatchMaxSeconds}s · ${pilot.dispatchRadiusKm}km`;
  });

  log("\nB) Public surfaces");

  const pages = [
    "/", "/join", "/ride", "/feed", "/order", "/orders", "/offers", "/agent",
    "/support", "/auth/sign-in", "/onboard/customer", "/onboard/driver",
    "/onboard/merchant", "/checkout/success",
  ];
  for (const p of pages) {
    await run(`GET ${p}`, async () => {
      const res = await fetch(`${base}${p}`, { redirect: "manual" });
      assert([200, 302, 307, 308].includes(res.status), `status ${res.status}`);
      return String(res.status);
    });
  }

  await run("Push worker is served and stays registered", async () => {
    const res = await fetch(`${base}/push-worker.js`);
    assert(res.ok, `status ${res.status}`);
    const body = await res.text();
    assert(body.includes("addEventListener('push'"), "no push handler");
    // /sw.js and /service-worker.js are deliberate tombstones that unregister
    // themselves; this one must not.
    assert(!body.includes("registration.unregister"), "push worker unregisters itself");
    return "ok";
  });

  for (const p of ["/checkout/ozow", "/api/webhooks/ozow", "/api/checkout/ozow/confirm"]) {
    await run(`GONE ${p}`, async () => {
      const res = await fetch(`${base}${p}`, { method: p.startsWith("/api") ? "POST" : "GET" });
      assert(res.status === 404 || res.status === 405, `expected gone, got ${res.status}`);
      return String(res.status);
    });
  }

  log("\nC) Money cannot be invented");

  await run("Orders cannot be created at a client-chosen price", async () => {
    const { res, data } = await jsonFetch("/api/bookings", {
      method: "POST",
      body: JSON.stringify({ type: "RIDE", total: 1, pickup: {}, dropoff: {} }),
    });
    assert(res.status === 405, `expected 405, got ${res.status}`);
    assert(String(data.error || "").includes("quote"), `unexpected message: ${data.error}`);
    return "refused";
  });

  await run("A quote requires a signed-in customer", async () => {
    for (const path of ["/api/transport/quote", "/api/agent/quote"]) {
      const { res } = await jsonFetch(path, { method: "POST", body: JSON.stringify({}) });
      assert(res.status === 401, `${path} returned ${res.status}`);
    }
    return "401 on both";
  });

  await run("Checkout requires a signed-in owner", async () => {
    const { res } = await jsonFetch("/api/checkout", {
      method: "POST",
      body: JSON.stringify({ bookingId: "anything", provider: "demo" }),
    });
    assert(res.status === 401, `expected 401, got ${res.status}`);
    return "401";
  });

  await run("Retired payment rail stays rejected", async () => {
    const { res } = await jsonFetch("/api/checkout", {
      method: "POST",
      body: JSON.stringify({ bookingId: "fake", provider: "ozow" }),
    });
    assert([400, 401, 404].includes(res.status), `status ${res.status}`);
    return String(res.status);
  });

  log("\nD) Locked things are locked");

  const locked = [
    "/api/stats", "/api/users", "/api/notifications", "/api/customer/bookings",
    "/api/drivers/jobs", "/api/drivers/me", "/api/drivers/earnings", "/api/devices",
    "/api/support", "/api/vendors/products", "/api/vendors/me",
    "/api/admin/approvals", "/api/admin/payments", "/api/admin/audit",
    "/api/admin/operations", "/api/admin/support", "/api/admin/analytics",
    "/api/cron/recovery",
  ];
  for (const path of locked) {
    await run(`LOCKED ${path}`, async () => {
      const { res } = await jsonFetch(path);
      assert(res.status === 401 || res.status === 403, `expected lock, got ${res.status}`);
      return String(res.status);
    });
  }

  await run("Anonymous order list is empty and carries no handover codes", async () => {
    const { res, data } = await jsonFetch("/api/bookings?take=5");
    assert(res.ok, `status ${res.status}`);
    const bookings = (data.bookings || []) as Array<{ otpCode?: string }>;
    if (data.scope === "anonymous") assert(bookings.length === 0, "anonymous list not empty");
    for (const b of bookings) assert(!b.otpCode, "handover code leaked in a list");
    return `scope=${data.scope}`;
  });

  await run("Public catalogue responds and is rate limited", async () => {
    const { res } = await jsonFetch("/api/vendors/catalog");
    assert(res.ok, `status ${res.status}`);
    // Spend the allowance from one address and confirm the limiter engages.
    let refused = 0;
    for (let i = 0; i < 75; i++) {
      const probe = await fetch(`${base}/api/vendors/catalog`, {
        headers: { "x-forwarded-for": "203.0.113.250" },
      });
      if (probe.status === 429) refused++;
    }
    assert(refused > 0, "the public catalogue accepted 75 rapid requests unthrottled");
    return `${refused} refused after the allowance`;
  });

  await run("Legacy ride estimate is marked non-bookable", async () => {
    const { res, data } = await jsonFetch("/api/ride/estimate", {
      method: "POST",
      body: JSON.stringify({
        pickup: { lat: -29.725, lng: 31.065 },
        dropoff: { lat: -29.614, lng: 31.119 },
      }),
    });
    assert(res.ok, `${res.status} ${data.error || ""}`);
    assert(data.bookable === false, "a planning estimate must say it is not bookable");
    return "bookable=false";
  });

  log("\n═══ RESULTS ═══");
  const failed = results.filter((r) => !r.ok);
  for (const r of failed) log(`FAIL  ${r.name}: ${r.detail}`);
  log(`\n${results.length - failed.length} passed · ${failed.length} failed · ${results.length} total`);
  log(
    "\nNot covered here: payment, dispatch, handover and tracking. Those need a" +
      "\nreal card, a real handset and two people. See docs/archive/PILOT_DRY_RUN.md.",
  );
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error("\nFATAL:", e instanceof Error ? e.message : e);
  process.exit(1);
});
