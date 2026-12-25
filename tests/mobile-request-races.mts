import assert from "node:assert/strict";
import { build } from "esbuild";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

// Actual request/cancellation code, a real loopback HTTP body, and synthetic
// session lookup. No Supabase, device, provider or production host is contacted.
const deadlineMs = 300;
const requestPath = fileURLToPath(new URL("../mobile/src/request.ts", import.meta.url));
const bundle = await build({
  stdin: { contents: `export * from ${JSON.stringify(requestPath)};`, resolveDir: fileURLToPath(new URL("..", import.meta.url)) },
  bundle: true, write: false, platform: "node", format: "iife", globalName: "nativeRequestService", logLevel: "silent",
  plugins: [{ name: "synthetic-native-session-boundary", setup(builder) {
    // Accelerate only this isolated compiled fixture's actual 15-second timer.
    builder.onLoad({ filter: /\/mobile\/src\/request-signal\.ts$/ }, async args => ({
      contents: (await readFile(args.path, "utf8")).replace("timeoutMs = 15_000", `timeoutMs = ${deadlineMs}`), loader: "ts",
    }));
    builder.onResolve({ filter: /^\.\/(session|api-base)$/ }, args => ({ path: args.path, namespace: "synthetic" }));
    builder.onLoad({ filter: /.*/, namespace: "synthetic" }, args => ({ loader: "js", contents:
      args.path === "./api-base" ? "export const API_BASE = fixture.base;" : "export const accessToken = () => fixture.token(); export const supabase=null; export const currentSession=async()=>null;",
    }));
  } }],
});
type Service = {
  publicFetch: (path: string, init?: RequestInit) => Promise<Response>;
  request: (path: string, init?: RequestInit) => Promise<unknown>;
};
function service(base: string, token: () => Promise<string | null>): Service {
  return new Function("fixture", `${bundle.outputFiles[0].text}\nreturn nativeRequestService;`)({ base, token }) as Service;
}
async function bounded<T>(pending: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([pending, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Request deadline guard did not settle")), 2500);
    })]);
  } finally { clearTimeout(timer); }
}

test("public native fetch retains its deadline after headers while the real HTTP body stalls", async () => {
  const server = createServer((req, response) => {
    response.setHeader("Content-Type", "application/json");
    if (req.url === "/warm") { response.end("{}"); return; }
    response.flushHeaders(); // Deliberately never complete this local JSON body.
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    await (await fetch(`${base}/warm`, { signal: AbortSignal.timeout(5000) })).json();
    const client = service(base, async () => null);
    const response = await client.publicFetch("/stalled-body");
    assert.equal(response.status, 200, "The fixture must reach headers before exercising the body deadline");
    await assert.rejects(bounded(response.json()), { name: "AbortError" });
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("native authenticated request bounds a stalled token lookup before HTTP can start", async () => {
  const client = service("http://127.0.0.1:59999", () => new Promise<string>(() => {}));
  await assert.rejects(bounded(client.request("/api/vendors/me")), error =>
    error instanceof Error && error.name === "ApiError" && (error as Error & { status: number }).status === 0);
});

test("caller cancellation during native token lookup remains cancellation rather than an action failure", async () => {
  const client = service("http://127.0.0.1:59999", () => new Promise<string>(() => {}));
  const controller = new AbortController();
  const pending = client.request("/api/vendors/me", { signal: controller.signal });
  controller.abort();
  await assert.rejects(bounded(pending), { name: "AbortError" });
});
