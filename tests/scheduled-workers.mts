import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const script = new URL("../scripts/run-scheduled-workers.sh", import.meta.url).pathname;
test("a selected but unconfigured scheduler fails, without claiming any worker ran", () => {
  const result = spawnSync("bash", [script], { env: { ...process.env, APP_URL: "", CRON_SECRET: "" }, encoding: "utf8" });
  assert.equal(result.status, 1); assert.match(result.stdout, /no workers ran/);
});
test("non-HTTPS origins are refused before sending a credential", () => {
  const result = spawnSync("bash", [script], { env: { ...process.env, APP_URL: "http://nowww.example", CRON_SECRET: "fake-secret" }, encoding: "utf8" });
  assert.equal(result.status, 1); assert.doesNotMatch(result.stdout + result.stderr, /fake-secret/);
});
test("a failed recovery still allows push and WhatsApp to run, and the job fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "nowww-worker-"));
  try {
    const calls = join(dir, "calls");
    writeFileSync(join(dir, "curl"), `#!/usr/bin/env bash
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) output="$2"; shift 2 ;;
    https://*) target="$1"; shift ;;
    -H|--proto|--connect-timeout|--max-time|-w) shift 2 ;;
    *) shift ;;
  esac
done
printf '%s\\n' "$target" >> "$CALLS"
printf '{}' > "$output"
case "$target" in */recovery) printf '500' ;; *) printf '200' ;; esac
`, { mode: 0o755 });
    const result = spawnSync("bash", [script], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`,
      APP_URL: "https://nowww.example/", CRON_SECRET: "fake-secret", CALLS: calls,
      NOWWW_SCHEDULED_WORKERS: "recovery push whatsapp" }, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"), [
      "https://nowww.example/api/cron/recovery", "https://nowww.example/api/cron/push", "https://nowww.example/api/cron/whatsapp",
    ]);
    assert.doesNotMatch(result.stdout + result.stderr, /fake-secret/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("notification-only selection cannot invoke commerce recovery or log upstream content", () => {
  const dir = mkdtempSync(join(tmpdir(), "nowww-worker-"));
  try {
    const calls = join(dir, "calls");
    writeFileSync(join(dir, "curl"), `#!/usr/bin/env bash
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) output="$2"; shift 2 ;;
    https://*) target="$1"; shift ;;
    -H|--proto|--connect-timeout|--max-time|-w) shift 2 ;;
    *) shift ;;
  esac
done
printf '%s\\n' "$target" >> "$CALLS"
printf '{"error":"fake-secret synthetic-person@example.invalid"}' > "$output"
printf '200'
`, { mode: 0o755 });
    const result = spawnSync("bash", [script], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`,
      APP_URL: "https://nowww.example", CRON_SECRET: "fake-secret", CALLS: calls, NOWWW_SCHEDULED_WORKERS: "push whatsapp" }, encoding: "utf8" });
    assert.equal(result.status, 0);
    assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"), [
      "https://nowww.example/api/cron/push", "https://nowww.example/api/cron/whatsapp",
    ]);
    assert.doesNotMatch(result.stdout + result.stderr, /fake-secret|synthetic-person/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an unknown worker is refused before any selected worker executes", () => {
  const result = spawnSync("bash", [script], { env: { ...process.env, APP_URL: "https://nowww.example",
    CRON_SECRET: "fake-secret", NOWWW_SCHEDULED_WORKERS: "push typo" }, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /no workers ran/);
  assert.doesNotMatch(result.stdout, /push status/);
});

test("default scheduling executes operations and push without payment or WhatsApp recovery", () => {
  const dir = mkdtempSync(join(tmpdir(), "nowww-worker-"));
  try {
    const calls = join(dir, "calls");
    writeFileSync(join(dir, "curl"), `#!/usr/bin/env bash
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) output="$2"; shift 2 ;;
    https://*) target="$1"; shift ;;
    -H|--proto|--connect-timeout|--max-time|-w) shift 2 ;;
    *) shift ;;
  esac
done
printf '%s\\n' "$target" >> "$CALLS"
printf '{}' > "$output"
printf '200'
`, { mode: 0o755 });
    const result = spawnSync("bash", [script], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`,
      APP_URL: "https://nowww.example", CRON_SECRET: "fake-secret", CALLS: calls, NOWWW_SCHEDULED_WORKERS: "" }, encoding: "utf8" });
    assert.equal(result.status, 0);
    assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"), [
      "https://nowww.example/api/cron/operations", "https://nowww.example/api/cron/push",
    ]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
