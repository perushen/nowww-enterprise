#!/usr/bin/env node
// Local binding presence and GET public health only. Never send CRON_SECRET.
import { pathToFileURL } from "node:url";

/** @param {{ APP_URL?: string, CRON_SECRET?: string }} env */
export async function checkSchedulerBindings(env = process.env, fetchHealth = fetch) {
  const bindings = {
    appUrlPresent: Boolean(env.APP_URL?.trim()),
    cronSecretPresent: Boolean(env.CRON_SECRET?.trim()),
    appOriginValid: false,
  };
  let origin;
  try {
    const url = new URL(env.APP_URL);
    if (url.protocol === "https:" && !url.username && !url.password &&
      !url.search && !url.hash && url.pathname === "/") {
      bindings.appOriginValid = true;
      origin = url.origin;
    }
  } catch { /* Report booleans only, never malformed input. */ }

  const health = { httpStatus: null, serviceValid: false, databaseUp: false,
    recoveryRecent: false, pushRecent: false, whatsappRecent: false };
  if (origin) {
    try {
      const response = await fetchHealth(new URL("/api/health", origin), {
        method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
      });
      health.httpStatus = response.status;
      if (response.ok) {
        const body = await response.json();
        health.serviceValid = body.service === "nowww-enterprise";
        health.databaseUp = body.db === "up";
        const recent = value => {
          const at = typeof value === "string" ? Date.parse(value) : NaN;
          return Number.isFinite(at) && at <= Date.now() + 60_000 && Date.now() - at <= 15 * 60_000;
        };
        health.recoveryRecent = recent(body.pilot?.recoverySweep?.lastRanAt);
        health.pushRecent = recent(body.push?.workerLastRanAt);
        health.whatsappRecent = recent(body.whatsapp?.queue?.workerLastRanAt);
      }
    } catch { /* Upstream errors/bodies may contain private details. */ }
  }
  const configured = Object.values(bindings).every(Boolean);
  const publicHealthReadable = health.httpStatus === 200 && health.serviceValid && health.databaseUp;
  return {
    mode: "check", workersInvoked: false, bindings, health, configured, publicHealthReadable,
    // Presence is observable here; matching the deployed credential requires
    // an authorised worker run, which this check deliberately does not do.
    deployedCredentialMatch: "UNVERIFIED",
    cadence: health.recoveryRecent && health.pushRecent ? "RECENT_RECEIPTS_CADENCE_UNVERIFIED" : "STALLED_OR_UNVERIFIED",
    ok: configured && publicHealthReadable,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkSchedulerBindings().then(result => {
    console.log(JSON.stringify(result));
    process.exitCode = result.ok ? 0 : 1;
  }).catch(() => {
    console.error("Scheduler binding check failed; no workers ran and no credential was sent.");
    process.exitCode = 1;
  });
}
