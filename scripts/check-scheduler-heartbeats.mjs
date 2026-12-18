#!/usr/bin/env node
// Observe natural worker runs through public health. Never call a cron endpoint.
import { pathToFileURL } from "node:url";

const paths = {
  operations: health => health?.pilot?.operationsSweep?.lastRanAt,
  recovery: health => health?.pilot?.recoverySweep?.lastRanAt,
  push: health => health?.push?.workerLastRanAt,
  whatsapp: health => health?.whatsapp?.queue?.workerLastRanAt,
};

export function createObservation(workers) {
  if (!workers.length || workers.some(worker => !Object.hasOwn(paths, worker))) {
    throw new Error("Choose operations, recovery, push and/or whatsapp workers");
  }
  return Object.fromEntries([...new Set(workers)].map(worker => [worker, {
    lastRanAt: null, advances: 0, recent: false, workerHealthy: false,
  }]));
}

export function observeHeartbeats(observation, health, now = Date.now()) {
  for (const [worker, state] of Object.entries(observation)) {
    const value = paths[worker](health);
    const time = typeof value === "string" ? Date.parse(value) : NaN;
    const valid = Number.isFinite(time) && time <= now;
    const previous = state.lastRanAt ? Date.parse(state.lastRanAt) : NaN;
    const priorHealthy = state.recent && state.workerHealthy;
    const sweep = worker === "operations" ? health?.pilot?.operationsSweep : health?.pilot?.recoverySweep;
    state.workerHealthy = worker === "operations" || worker === "recovery"
      ? sweep?.errorCount === 0 && !sweep.unreadable && !sweep.stalled
      : worker === "push" ? !health?.push?.error : true;
    state.recent = valid && now - time <= 15 * 60_000 && (!Number.isFinite(previous) || time >= previous);
    // Two consecutive, healthy advances. The first good sample after a
    // gap establishes a new baseline. Cached values never count as runs.
    if (!state.recent || !state.workerHealthy || !priorHealthy || time - previous > 15 * 60_000) {
      state.advances = 0;
    } else if (time > previous) state.advances++;
    if (valid && (!Number.isFinite(previous) || time > previous)) state.lastRanAt = value;
  }
  return observation;
}

export function schedulerResult(observation, requiredAdvances = 2) {
  const checks = Object.entries(observation).map(([worker, state]) => ({
    worker, ...state, ok: state.recent && state.workerHealthy && state.advances >= requiredAdvances,
  }));
  return { status: checks.every(check => check.ok) ? "CADENCE_OBSERVED" : "CADENCE_UNPROVEN", checks };
}

export async function main() {
  const base = new URL(process.env.SMOKE_BASE_URL || "https://nowww.co.za");
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.username || base.password || base.search || base.hash || (base.protocol !== "https:" && !(loopback && base.protocol === "http:"))) {
    throw new Error("Use an HTTPS app URL, or HTTP loopback, without credentials/query/fragment");
  }
  const seconds = Number(process.env.NOWWW_SCHEDULER_OBSERVE_SECONDS ?? 660);
  if (!Number.isInteger(seconds) || seconds < 30 || seconds > 3600) {
    throw new Error("NOWWW_SCHEDULER_OBSERVE_SECONDS must be 30–3600 (default 660)");
  }
  const workers = (process.env.NOWWW_SCHEDULED_WORKERS || "operations push").trim().split(/\s+/);
  const observation = createObservation(workers);
  const url = new URL("/api/health", base);
  const deadline = Date.now() + seconds * 1000;
  console.log(`Observing ${workers.join(", ")} for ${seconds}s; GET /api/health only.`);
  let readFailures = 0;
  do {
    try {
      const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error("Health request failed");
      const health = await response.json();
      if (health.service !== "nowww-enterprise" || health.db !== "up") throw new Error("Unexpected health service");
      observeHeartbeats(observation, health);
    } catch {
      readFailures++;
      for (const state of Object.values(observation)) { state.recent = false; state.advances = 0; }
      console.error("Health sample unavailable; no worker response or credential was logged.");
    }
    console.log(JSON.stringify(schedulerResult(observation)));
    if (schedulerResult(observation).status === "CADENCE_OBSERVED" || Date.now() >= deadline) break;
    await new Promise(resolve => setTimeout(resolve, Math.min(30_000, deadline - Date.now())));
  } while (true);
  const result = schedulerResult(observation);
  console.log(JSON.stringify({ ...result, readFailures }));
  process.exitCode = result.status === "CADENCE_OBSERVED" ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("Scheduler observation failed; check URL, worker selection and observation duration.");
    process.exitCode = 1;
  });
}
