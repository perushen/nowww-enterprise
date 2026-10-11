import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { workerOrigin } from "../scripts/worker-origin.mjs";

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
printf '{"private":"fake-secret customer-phone"}' > "$output"
case "$target" in */recovery) printf '500' ;; *) printf '200' ;; esac
`, { mode: 0o755 });
    const result = spawnSync("bash", [script], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`,
      APP_URL: "https://nowww.example/", CRON_SECRET: "fake-secret", CALLS: calls }, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"), [
      "https://nowww.example/api/cron/recovery", "https://nowww.example/api/cron/push", "https://nowww.example/api/cron/whatsapp",
    ]);
    assert.doesNotMatch(result.stdout + result.stderr, /fake-secret/);
    assert.doesNotMatch(result.stdout + result.stderr, /customer-phone/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("worker credentials can only target a public HTTPS origin", () => {
  assert.equal(workerOrigin("https://nowww.co.za/"), "https://nowww.co.za");
  assert.equal(workerOrigin("https://review-nowww.vercel.app:443"), "https://review-nowww.vercel.app");
  for (const value of ["http://nowww.co.za", "https://user:password@nowww.co.za", "https://nowww.co.za/path", "https://nowww.co.za/?token=secret", "https://nowww.co.za/#private", "https://nowww.co.za:8443", "https://127.0.0.1", "https://localhost", "https://worker.local", "https://[::1]", "https://nowww.co.za\n"]) {
    assert.throws(() => workerOrigin(value), Error, value);
  }
});

test("invalid origin, secret header or channel scope makes no network call", () => {
  const dir = mkdtempSync(join(tmpdir(), "nowww-worker-denied-"));
  try {
    const calls = join(dir, "calls");
    writeFileSync(join(dir, "curl"), '#!/usr/bin/env bash\nprintf "called" >> "$CALLS"\n', { mode: 0o755 });
    for (const extra of [{ APP_URL: "https://fake-secret@nowww.example" }, { CRON_SECRET: "fake-secret\r\nX-Extra: yes" }, { WORKER_CHANNELS: "unsupported" }]) {
      const result = spawnSync("bash", [script], { env: { ...process.env, APP_URL: "https://nowww.example", CRON_SECRET: "fake-secret", PATH: `${dir}:${process.env.PATH}`, CALLS: calls, ...extra }, encoding: "utf8" });
      assert.equal(result.status, 1);
      assert.doesNotMatch(result.stdout + result.stderr, /fake-secret|X-Extra/);
    }
    assert.throws(() => readFileSync(calls), /ENOENT/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("explicit web scope excludes WhatsApp and a transport failure stays a failure", () => {
  const dir = mkdtempSync(join(tmpdir(), "nowww-worker-web-"));
  try {
    const calls = join(dir, "calls");
    writeFileSync(join(dir, "curl"), `#!/usr/bin/env bash
for value in "$@"; do
  case "$value" in https://*) printf '%s\\n' "$value" >> "$CALLS" ;; esac
done
if [ "$TRANSPORT_FAILURE" = "1" ]; then exit 28; fi
printf '200'
`, { mode: 0o755 });
    const env = { ...process.env, APP_URL: "https://nowww.example", CRON_SECRET: "fake-secret", PATH: `${dir}:${process.env.PATH}`, CALLS: calls, WORKER_CHANNELS: "web", TRANSPORT_FAILURE: "0" };
    const success = spawnSync("bash", [script], { env, encoding: "utf8" });
    assert.equal(success.status, 0, success.stderr);
    assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"), ["https://nowww.example/api/cron/recovery", "https://nowww.example/api/cron/push"]);
    const failure = spawnSync("bash", [script], { env: { ...env, TRANSPORT_FAILURE: "1" }, encoding: "utf8" });
    assert.equal(failure.status, 1);
    assert.match(failure.stdout, /recovery status transport_error/);
    assert.match(failure.stdout, /push status transport_error/);
    assert.doesNotMatch(failure.stdout + failure.stderr, /fake-secret/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
