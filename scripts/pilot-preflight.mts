import { evaluatePilotHealth } from "../lib/pilot-preflight";

// No dotenv, database client, fixture writer or provider mutation is imported.
const base = new URL(process.env.SMOKE_BASE_URL || "https://nowww.co.za");
if (base.username || base.password || base.search || base.hash || base.pathname !== "/" ||
    (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)))) {
  throw new Error("SMOKE_BASE_URL must be an HTTPS origin (or local HTTP), without credentials, path, query or fragment");
}
try {
  const response = await fetch(new URL("/api/health", base), {
    signal: AbortSignal.timeout(15_000), redirect: "error", cache: "no-store",
  });
  if (response.status !== 200 || response.redirected || response.url !== new URL("/api/health", base).href) {
    throw new Error(`Health HTTP ${response.status}`);
  }
  const mediaType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") throw new Error("Health media type is not JSON");
  const result = evaluatePilotHealth(await response.json(), {
    whatsapp: process.env.NOWWW_PILOT_WHATSAPP === "true",
    livePayments: process.env.NOWWW_PILOT_LIVE_PAYMENTS === "true",
  });
  console.log(JSON.stringify(result, null, 2));
  console.log("Manual gates remain: merchant approval/catalogue, collection or staffed delivery, device UAT, current provider-mode verification and rollback. This read-only check creates no users or orders.");
  process.exitCode = result.ok ? 0 : 1;
} catch (error) {
  console.error(error instanceof Error && /^Health HTTP \d+$/.test(error.message) ? error.message : "Preflight could not read production health; no changes were made.");
  process.exitCode = 1;
}
