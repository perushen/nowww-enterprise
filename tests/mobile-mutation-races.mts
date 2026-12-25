import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import test from "node:test";

// Compile the actual mutation helpers and request cancellation code. Only the
// token lookup and HTTP boundary are synthetic; no accounts or hosts are used.
const bundle = await build({
  stdin: {
    contents: `
      export { confirmRide, acknowledgeOrder, renewCode, confirmPrices, documentChecklist, documentTarget, reportDocument } from "./mobile/src/api";
      export { driverApi } from "./mobile/src/driver-api";
      export { chatApi } from "./mobile/src/chat-api";
    `,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  bundle: true, write: false, platform: "node", format: "iife", globalName: "nativeMutations", logLevel: "silent",
  plugins: [{ name: "synthetic-mutation-boundaries", setup(builder) {
    builder.onResolve({ filter: /^\.\/(session|api-base)$/ }, args => ({ path: args.path, namespace: "synthetic" }));
    builder.onLoad({ filter: /.*/, namespace: "synthetic" }, args => ({ loader: "js", contents:
      args.path === "./session" ? "export const accessToken = () => fixture.token(); export const supabase=null; export const currentSession=async()=>({user:{id:'synthetic-owner'},access_token:await fixture.token()});"
        : "export const API_BASE = 'https://synthetic.invalid';",
    }));
  } }],
});

type Service = {
  confirmRide: (token: string,quoteId:string,subject:string, signal: AbortSignal) => Promise<unknown>;
  acknowledgeOrder: (id: string, action: "prepare", signal: AbortSignal) => Promise<unknown>;
  renewCode: (id: string, stage: "pickup", signal: AbortSignal) => Promise<unknown>;
  confirmPrices: (items: { id: string; price: number }[], signal: AbortSignal) => Promise<unknown>;
  documentChecklist: (signal: AbortSignal) => Promise<unknown>;
  documentTarget: (input: typeof documentInput, signal: AbortSignal) => Promise<unknown>;
  reportDocument: (input: typeof documentReport, signal: AbortSignal) => Promise<unknown>;
  driverApi: { act: (id: string, action: string, otp: string, signal: AbortSignal) => Promise<unknown> };
  chatApi: { open: (id: string, kind: "CUSTOMER_MERCHANT", signal: AbortSignal) => Promise<unknown> };
};
function service(token: () => Promise<string>, fetch: (url: string, init: RequestInit) => Promise<Response>): Service {
  return new Function("fixture", "fetch", `${bundle.outputFiles[0].text}\nreturn nativeMutations;`)({ token }, fetch) as Service;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>(done => { resolve = done; }), resolve: (value: T) => resolve(value) };
}
const documentInput = { kind: "id", contentType: "image/jpeg", sizeBytes: 3 };
const documentReport = { ...documentInput, storagePath: "synthetic-user/id/file.jpg", originalName: "synthetic-id.jpg" };
const mutations: Array<{
  name: string; path: string; body: unknown; method?: string;
  call: (client: Service, signal: AbortSignal) => Promise<unknown>;
}> = [
  { name: "ride confirmation", path: "/api/transport/confirm", body: { token: "synthetic-quote", confirmed: true },
    call: (client, signal) => client.confirmRide("synthetic-quote","q1","synthetic-owner",signal) },
  { name: "General pickup", path: "/api/drivers/jobs", body: { bookingId: "synthetic-job", action: "start", otp: "123456" },
    call: (client, signal) => client.driverApi.act("synthetic-job", "start", "123456", signal) },
  { name: "merchant preparing", path: "/api/vendors/orders/ack", body: { bookingId: "synthetic-job", action: "prepare" },
    call: (client, signal) => client.acknowledgeOrder("synthetic-job", "prepare", signal) },
  { name: "merchant pickup code", path: "/api/bookings/synthetic-job/otp", body: { action: "resend", stage: "pickup" },
    call: (client, signal) => client.renewCode("synthetic-job", "pickup", signal) },
  { name: "merchant prices", path: "/api/vendors/products/confirm", body: { items: [{ id: "synthetic-product", price: 12.5 }] },
    call: (client, signal) => client.confirmPrices([{ id: "synthetic-product", price: 12.5 }], signal) },
  { name: "merchant conversation", path: "/api/chat", body: { bookingId: "synthetic-job", kind: "CUSTOMER_MERCHANT" },
    call: (client, signal) => client.chatApi.open("synthetic-job", "CUSTOMER_MERCHANT", signal) },
  { name: "document checklist", path: "/api/onboarding/documents", method: "GET", body: undefined,
    call: (client, signal) => client.documentChecklist(signal) },
  { name: "document target", path: "/api/onboarding/documents/target", body: documentInput,
    call: (client, signal) => client.documentTarget(documentInput, signal) },
  { name: "document submission", path: "/api/onboarding/documents", body: documentReport,
    call: (client, signal) => client.reportDocument(documentReport, signal) },
];

for (const mutation of mutations) {
  test(`${mutation.name} cannot begin HTTP after its account/focus retires during token lookup`, async () => {
    const token = deferred<string>();
    const entered = deferred<void>();
    let requests = 0;
    const client = service(() => { entered.resolve(); return token.promise; }, async () => {
      requests++; return new Response("{}");
    });
    const scope = new AbortController();
    const pending = mutation.call(client, scope.signal);
    await entered.promise;
    scope.abort();
    await assert.rejects(pending, { name: "AbortError" });
    token.resolve("synthetic-retired-token");
    await Promise.resolve();
    assert.equal(requests, 0);
  });

  test(`${mutation.name} aborts HTTP when its account/focus retires after token lookup`, async () => {
    const entered = deferred<void>();
    const client = service(async () => "synthetic-token", async (_url, init) => {
      entered.resolve();
      return new Promise<Response>((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(new Error("Synthetic HTTP aborted")), { once: true });
      });
    });
    const scope = new AbortController();
    const pending = mutation.call(client, scope.signal);
    await entered.promise;
    scope.abort();
    await assert.rejects(pending, { name: "AbortError" });
  });

  test(`${mutation.name} retains its authenticated request contract while current`, async () => {
    let requests = 0;
    const client = service(async () => "synthetic-token", async (url, init) => {
      requests++;
      assert.equal(new URL(url).pathname, mutation.path);
      assert.equal(init.method ?? "GET", mutation.method ?? "POST");
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer synthetic-token");
      assert.deepEqual(init.body === undefined ? undefined : JSON.parse(String(init.body)), mutation.body);
      assert.equal(init.signal!.aborted, false);
      if(mutation.path==="/api/transport/confirm")return {status:200,ok:true,url,redirected:false,headers:new Headers({"content-type":"application/json"}),json:async()=>({bookingId:"trip_q1",paymentStatus:"UNPAID"})} as Response;
      return new Response('{"ok":true}', { status: 200 });
    });
    assert.deepEqual(await mutation.call(client, new AbortController().signal), mutation.path==="/api/transport/confirm"?{bookingId:"trip_q1",paymentStatus:"UNPAID"}:{ ok: true });
    assert.equal(requests, 1);
  });
}
