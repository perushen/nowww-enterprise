/**
 * Read-only smoke test against a running server. Does not create bookings or
 * certify provider approval, payment delivery or operational pilot readiness.
 * Usage: npm run smoke  (defaults to http://localhost:3000)
 */
import "dotenv/config";

const base = (process.env.SMOKE_BASE_URL || "http://localhost:3000").replace(
  /\/$/,
  "",
);

type Check = { name: string; ok: boolean; detail?: string };

async function check(
  name: string,
  fn: () => Promise<void>,
): Promise<Check> {
  try {
    await fn();
    return { name, ok: true };
  } catch (e) {
    return {
      name,
      ok: false,
      detail: e instanceof Error ? e.message : String(e),
    };
  }
}

async function main() {
  console.log(`Smoke testing ${base}\n`);

  const results: Check[] = [];

  results.push(
    await check("GET /api/health", async () => {
      const res = await fetch(`${base}/api/health`);
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = await res.json();
      if (data.service !== "nowww-enterprise") throw new Error("unexpected service field");
      if (data.db !== "up") throw new Error(`database is ${data.db || "unknown"}`);
      console.log(
        `  milestones ${data.milestones?.complete}/${data.milestones?.total} · db=${data.db}`,
      );
    }),
  );

  results.push(
    await check("GET /", async () => {
      const res = await fetch(base);
      if (!res.ok) throw new Error(`status ${res.status}`);
    }),
  );

  results.push(
    await check("GET /ride", async () => {
      const res = await fetch(`${base}/ride`);
      if (!res.ok) throw new Error(`status ${res.status}`);
    }),
  );

  results.push(
    await check("GET /auth/sign-in", async () => {
      const res = await fetch(`${base}/auth/sign-in`);
      if (!res.ok) throw new Error(`status ${res.status}`);
    }),
  );

  results.push(
    await check("GET /api/vendors/catalog", async () => {
      const res = await fetch(`${base}/api/vendors/catalog`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `status ${res.status}`);
      if (!Array.isArray(data.merchants)) throw new Error("no merchants array");
    }),
  );

  results.push(
    await check("GET /api/bookings", async () => {
      const res = await fetch(`${base}/api/bookings?take=5`);
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data.bookings)) throw new Error("no bookings array");
      // Anonymous scope is empty (enterprise isolation)
      if (data.scope === "anonymous" && data.bookings.length > 0) {
        throw new Error("anonymous list must be empty");
      }
      // Bulk lists must never expose OTP
      for (const b of data.bookings) {
        if (b.otpCode) throw new Error("otpCode leaked in list");
      }
    }),
  );

  results.push(
    await check("GET /api/stats", async () => {
      const res = await fetch(`${base}/api/stats`);
      // 200 when ADMIN_ALLOW_PUBLIC / local demo; 401 when enterprise-locked
      if (res.status === 401 || res.status === 403) {
        console.log("  stats locked (enterprise auth) — ok");
        return;
      }
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = await res.json();
      if (!data.stats) throw new Error("no stats");
      for (const b of data.recentBookings || []) {
        if (b.otpCode) throw new Error("otpCode leaked in stats");
      }
    }),
  );

  results.push(
    await check("GET /api/users locked or admin", async () => {
      const res = await fetch(`${base}/api/users`);
      if (res.status === 401 || res.status === 403) {
        console.log("  users locked (enterprise) — ok");
        return;
      }
      if (!res.ok) throw new Error(`status ${res.status}`);
      // Public admin demo mode only
      const data = await res.json();
      if (!Array.isArray(data.users)) throw new Error("no users array");
    }),
  );

  results.push(
    await check("GET /api/drivers/live", async () => {
      const res = await fetch(`${base}/api/drivers/live`);
      // Tracking is available to an authenticated party to a booking.
      if (res.status === 401 || res.status === 403) {
        console.log("  tracking locked (booking-scoped auth) — ok");
        return;
      }
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data.drivers)) throw new Error("no drivers");
    }),
  );

  console.log("\nResults:");
  let failed = 0;
  for (const r of results) {
    console.log(`${r.ok ? "✓" : "✗"} ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
    if (!r.ok) failed++;
  }

  console.log(
    failed
      ? `\nFAILED ${failed}/${results.length}`
      : `\nALL PASSED ${results.length}/${results.length}`,
  );
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
