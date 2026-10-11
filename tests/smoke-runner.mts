import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import test from "node:test";

async function smoke(options: { db?: string; trackingStatus?: number; legacyCompatible?: boolean } = {}) {
  const methods: string[] = [];
  const server = createServer((req, res) => {
    methods.push(req.method ?? "");
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    res.setHeader("Content-Type", "application/json");
    let body: unknown = {};
    if (path === "/api/health") body = { service: "nowww-enterprise", db: options.db ?? "up" };
    else if (path === "/api/bookings") {
      if (req.method === "POST") {
        res.statusCode = options.legacyCompatible ? 200 : 405;
        body = { error: "Use a reviewed quote", booking: { id: "obsolete-fixture" } };
      } else body = { scope: "anonymous", bookings: [] };
    } else if (path === "/api/vendors/catalog") body = { merchants: [] };
    else if (path === "/api/drivers/live") {
      res.statusCode = options.trackingStatus ?? (options.legacyCompatible ? 200 : 401);
      body = { drivers: [] };
    } else if (["/api/stats", "/api/users"].includes(path)) res.statusCode = 401;
    else if (path === "/admin") res.statusCode = options.legacyCompatible ? 200 : 503;
    else if (!["/", "/ride", "/auth/sign-in"].includes(path)) res.statusCode = 404;
    res.end(JSON.stringify(body));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/smoke.ts"], {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: { ...process.env, SMOKE_BASE_URL: `http://127.0.0.1:${address.port}` },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15_000,
    });
    let output = "";
    child.stdout.on("data", data => { output += String(data); });
    child.stderr.on("data", data => { output += String(data); });
    const status = await new Promise<number | null>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", resolve);
    });
    return { status, output, methods };
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test("smoke accepts protected tracking and uses only read operations", async () => {
  const result = await smoke();
  assert.equal(result.status, 0, result.output);
  assert.ok(result.methods.length >= 9);
  assert.ok(result.methods.every(method => method === "GET"), "smoke attempted to write data");
});

test("HTTP 200 health with a disconnected database fails the smoke command", async () => {
  const result = await smoke({ db: "down", legacyCompatible: true });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /database.*down|db=down/i);
});

test("tracking server failures cannot be mistaken for an authentication boundary", async () => {
  const result = await smoke({ trackingStatus: 500 });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /GET \/api\/drivers\/live.*500/);
});
