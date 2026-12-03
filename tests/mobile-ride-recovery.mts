import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

// Exercise the native SecureStore branch and actual serialization/deadline
// logic. Only the OS/keystore boundary and its latency are controlled here;
// these tests do not establish physical-device keystore acceptance.
const bundle = await build({
  stdin: { contents: 'export * from "./mobile/src/ride-recovery";', resolveDir: fileURLToPath(new URL("..", import.meta.url)) },
  bundle: true, write: false, platform: "node", format: "iife", globalName: "rideRecovery", logLevel: "silent",
  plugins: [{ name: "controlled-native-keystore", setup(builder) {
    builder.onLoad({ filter: /\/mobile\/src\/request-signal\.ts$/ }, async args => ({ contents: (await readFile(args.path, "utf8")).replace("timeoutMs = 15_000", "timeoutMs = 50"), loader: "ts" }));
    builder.onResolve({ filter: /^(react-native|expo-secure-store)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", contents: args.path === "react-native"
      ? 'export const Platform = { OS: "android" };'
      : 'export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const getItemAsync = (...args) => fixture.get(...args); export const setItemAsync = (...args) => fixture.set(...args); export const deleteItemAsync = (...args) => fixture.remove(...args);' }));
  } }],
});
type Recovery = {
  loadRideRecovery(owner: string): Promise<{ quoteId: string } | null>;
  saveRideRecovery(owner: string, quoteId: string): Promise<{ quoteId: string }>;
  clearRideRecovery(owner: string, quoteId: string): Promise<void>;
};
function fixture() {
  const values = new Map<string, string>();
  const boundary = {
    get: async (key: string, options: { keychainAccessible: number }) => { assert.equal(options.keychainAccessible, 6); return values.get(key) ?? null; },
    set: async (key: string, value: string, options: { keychainAccessible: number }) => { assert.equal(options.keychainAccessible, 6); values.set(key, value); },
    remove: async (key: string) => { values.delete(key); },
  };
  const service = new Function("fixture", `${bundle.outputFiles[0].text}\nreturn rideRecovery;`)(boundary) as Recovery;
  return { values, boundary, service };
}

test("native recovery stores only the opaque reference and isolates signed-in owners", async () => {
  const { values, service } = fixture();
  await service.saveRideRecovery("rider-a", "quote-123");
  assert.deepEqual([...values], [["ride.pending.rider-a", '{"quoteId":"quote-123"}']]);
  assert.deepEqual(await service.loadRideRecovery("rider-a"), { quoteId: "quote-123" });
  assert.equal(await service.loadRideRecovery("rider-b"), null);
  await assert.rejects(service.loadRideRecovery("../rider-a"));
});

test("concurrent native confirmations preserve the first unresolved request", async () => {
  const { service } = fixture();
  const [first, second] = await Promise.all([service.saveRideRecovery("rider-a", "first"), service.saveRideRecovery("rider-a", "second")]);
  assert.deepEqual(first, { quoteId: "first" });
  assert.deepEqual(second, { quoteId: "first" });
  await assert.rejects(service.clearRideRecovery("rider-a", "second"), /different pending/);
  assert.deepEqual(await service.loadRideRecovery("rider-a"), { quoteId: "first" });
});

test("corrupt native recovery cannot be overwritten or adopted", async () => {
  const { service, values } = fixture();
  for (const raw of ['{"quoteId":"first","token":"must-not-persist"}', '{"quoteId":"../other"}', 'null', '[]', '{"quoteId":1}', '{']) {
    values.set("ride.pending.rider-a", raw);
    await assert.rejects(service.loadRideRecovery("rider-a"));
    await assert.rejects(service.saveRideRecovery("rider-a", "new"));
    assert.equal(values.get("ride.pending.rider-a"), raw);
  }
});

test("silent keystore writes and deletes cannot report durable success", async () => {
  const { service, boundary, values } = fixture();
  const set = boundary.set;
  boundary.set = async () => {};
  await assert.rejects(service.saveRideRecovery("rider-a", "first"), /could not be saved/);
  assert.equal(await service.loadRideRecovery("rider-a"), null);
  boundary.set = set;
  await service.saveRideRecovery("rider-a", "first");
  boundary.remove = async () => {};
  await assert.rejects(service.clearRideRecovery("rider-a", "first"), /could not be cleared/);
  assert.equal(values.get("ride.pending.rider-a"), '{"quoteId":"first"}');
});

test("a timed-out native write keeps its owner queue until the actual write settles", async () => {
  const { service, boundary, values } = fixture();
  let release!: () => void;
  let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  boundary.set = async (key, value) => {
    entered();
    await new Promise<void>(resolve => { release = resolve; });
    values.set(key, value);
  };
  const saving = service.saveRideRecovery("rider-a", "late-first");
  await started;
  await assert.rejects(saving, { name: "AbortError" });
  // The timed-out operation may still succeed. A fresh read must wait for it,
  // rather than conclude there is no marker and authorize another POST.
  const restoring = service.loadRideRecovery("rider-a");
  release();
  assert.deepEqual(await restoring, { quoteId: "late-first" });
  assert.deepEqual(await service.saveRideRecovery("rider-a", "different"), { quoteId: "late-first" });
});

test("successful recovery clears only its exact reference and permits the next request", async () => {
  const { service } = fixture();
  await service.saveRideRecovery("rider-a", "first");
  await service.clearRideRecovery("rider-a", "first");
  assert.equal(await service.loadRideRecovery("rider-a"), null);
  await service.saveRideRecovery("rider-a", "next");
  await assert.rejects(service.clearRideRecovery("rider-a", "first"));
  assert.deepEqual(await service.loadRideRecovery("rider-a"), { quoteId: "next" });
});
