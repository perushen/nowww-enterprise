import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/**
 * A deployment that cannot happen is worse than a slow one.
 *
 * Production publishes by merging to main, and the founder reviews from a
 * phone. Vercel's Hobby plan does not degrade a too-frequent cron: it rejects
 * the whole deployment with "Hobby accounts are limited to daily cron jobs", so
 * one schedule in this file can stop every subsequent release, with nothing
 * wrong in the application and no way to diagnose it from a phone.
 *
 * This suite is the tripwire. It fails in CI — which is readable from a phone —
 * rather than at deploy time.
 *
 * ON MOVING TO VERCEL PRO: change `/api/cron/push` to "* * * * *" in
 * vercel.json and set HOBBY_PLAN below to false, in the same commit. Minute
 * level is what dispatch actually needs; the daily entry is only a backstop
 * that drains the queue, and until the plan changes the real cadence has to
 * come from an authorised external scheduler calling /api/cron/push.
 */
const HOBBY_PLAN = true;

type Cron = { path: string; schedule: string };

const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as {
  crons?: Cron[];
};
const crons = config.crons ?? [];

/** True when a five-field expression can fire more than once in a day. */
function subDaily(schedule: string) {
  const [minute, hour] = schedule.trim().split(/\s+/);
  if (minute === undefined || hour === undefined) return true;
  const repeats = (field: string) => field === "*" || field.includes(",") || field.includes("-") || field.includes("/");
  return repeats(minute) || repeats(hour);
}

test("every declared cron has a path and a five-field schedule", () => {
  assert.ok(crons.length > 0, "vercel.json declares no cron at all");
  for (const cron of crons) {
    assert.ok(cron.path.startsWith("/api/cron/"), `${cron.path} is not a cron endpoint`);
    assert.equal(cron.schedule.trim().split(/\s+/).length, 5, `${cron.path} has a malformed schedule`);
  }
});

test("the declared crons are accepted by the plan this project deploys on", () => {
  if (!HOBBY_PLAN) return;
  // Hobby also caps the number of cron jobs at two.
  assert.ok(crons.length <= 2, `Hobby allows two cron jobs; vercel.json declares ${crons.length}`);
  for (const cron of crons) {
    assert.equal(
      subDaily(cron.schedule),
      false,
      `${cron.path} is scheduled "${cron.schedule}", which runs more than once a day. ` +
        "Vercel Hobby rejects the entire deployment for this. Either make it daily, " +
        "or move the project to Pro and set HOBBY_PLAN to false in this file.",
    );
  }
});

test("the push worker is not relied on for dispatch at its backstop cadence", () => {
  const push = crons.find((cron) => cron.path === "/api/cron/push");
  assert.ok(push, "/api/cron/push is not scheduled at all, so no queued push is ever sent");
  // Documented rather than asserted away: at a daily cadence this entry only
  // drains and expires the queue. Anything time-critical needs the external
  // scheduler, and /api/health reports the backlog when neither is running.
  if (HOBBY_PLAN) assert.equal(subDaily(push.schedule), false);
});
