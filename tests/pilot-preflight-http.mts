import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import test from "node:test";

const fixture = () => {
  const time = new Date().toISOString();
  return {
    ok: true, service: "nowww-enterprise", db: "up", enterprise: {
      ready: true, readinessStatus: "CONFIG_CLEAN_UNVERIFIED", blocking: [], adminLocked: true,
      emailSignInProven: true, emailSignInLastAt: time, paymentsConfigured: true,
      paymentProvider: "paystack", paymentMode: "test", paystackWebhookProven: true,
      paystackWebhookLastAt: time, paystackWebhookMode: "test",
    },
    pilot: { recoverySweepConfigured: true, recoverySweep: {
      errorCount: 0, stalled: false, lastRanAt: time, minutesAgo: 0,
    } },
    push: { workerStalled: false, abandoned: 0, schedulerStalled: false, workerLastRanAt: time },
  };
};

async function run(status: number, contentType: string, body: unknown) {
  const paths: string[] = [];
  const server = createServer((req, res) => {
    paths.push(`${req.method} ${req.url}`);
    res.writeHead(status, { "Content-Type": contentType, ...(status === 302 ? { Location: "/other" } : {}) });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert(address && typeof address !== "string");
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(process.execPath, ["--import", "tsx", "scripts/pilot-preflight.mts"], {
        env: { ...process.env, SMOKE_BASE_URL: `http://127.0.0.1:${address.port}`,
          NOWWW_PILOT_WHATSAPP: "false", NOWWW_PILOT_LIVE_PAYMENTS: "false" },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "", stderr = "";
      child.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; });
      child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
      child.on("error", reject);
      child.on("close", code => resolve({ code, stdout, stderr }));
    });
    assert.deepEqual(paths, ["GET /api/health"]);
    return result;
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

test("only direct exact HTTP 200 JSON proves automated preflight; UAT still required", async () => {
  const result = await run(200, "application/json; charset=utf-8", fixture());
  assert.equal(result.code, 0);
  assert.match(result.stdout, /CHECKS_PASSED_UAT_REQUIRED/);
});

for (const status of [201, 202, 206, 207, 302, 503]) {
  test(`HTTP ${status} cannot pass a healthy-looking receipt`, async () => {
    const result = await run(status, "application/json", fixture());
    assert.equal(result.code, 1);
    assert.doesNotMatch(result.stdout, /CHECKS_PASSED_UAT_REQUIRED/);
  });
}

for (const type of ["text/html", "text/plain", "application/jsonp"]) {
  test(`non-JSON media type ${type} fails even when body parses`, async () => {
    const result = await run(200, type, fixture());
    assert.equal(result.code, 1);
    assert.doesNotMatch(result.stdout, /CHECKS_PASSED_UAT_REQUIRED/);
  });
}

test("a contradictory response from a different service fails", async () => {
  const result = await run(200, "application/json", { ...fixture(), service: "unrelated" });
  assert.equal(result.code, 1);
  assert.match(result.stdout, /BLOCKED/);
});
