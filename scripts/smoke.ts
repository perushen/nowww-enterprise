/**
 * Smoke test against a running server.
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
      if (!data.service) throw new Error("missing service field");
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
    await check("GET /admin", async () => {
      const res = await fetch(`${base}/admin`);
      if (!res.ok) throw new Error(`status ${res.status}`);
    }),
  );

  results.push(
    await check("POST /api/bookings", async () => {
      const res = await fetch(`${base}/api/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "RIDE",
          total: 99,
          userName: "Smoke Test",
          userEmail: `smoke+${Date.now()}@nowww.local`,
          pickup: { address: "Umhlanga", lat: -29.725, lng: 31.065 },
          dropoff: { address: "Airport", lat: -29.614, lng: 31.119 },
          aiAgentLog: { source: "smoke" },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `status ${res.status}`);
      if (!data.booking?.id) throw new Error("no booking id");
      console.log(`  booking ${data.booking.id.slice(0, 12)}…`);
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
