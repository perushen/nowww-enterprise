import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

// Compile the actual native service. Only unavailable SDK/device/API boundaries
// are synthetic: these tests never acquire GPS, authenticate or call a host.
const locationPath = fileURLToPath(new URL("../mobile/src/location.ts", import.meta.url));
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>(done => { resolve = done; }), resolve: (value: T) => resolve(value) };
};
const coordinates = { latitude: -30, longitude: 31, accuracy: 5 };
const source = await readFile(locationPath, "utf8");
const bundle = await build({
  stdin: { contents: `export * from ${JSON.stringify(locationPath)};`, resolveDir: fileURLToPath(new URL("..", import.meta.url)) },
  bundle: true, write: false, platform: "node", format: "iife", globalName: "nativeLocationService", logLevel: "silent",
  plugins: [{ name: "synthetic-native-location-boundaries", setup(builder) {
    builder.onLoad({ filter: /\/mobile\/src\/location\.ts$/ }, () => ({ contents: source, loader: "ts" }));
    builder.onResolve({ filter: /^(expo-location|expo-secure-store|expo-task-manager|react-native)$|^\.\/(driver-api|theme)$/ }, args => ({ path: args.path, namespace: "synthetic" }));
    builder.onLoad({ filter: /.*/, namespace: "synthetic" }, args => ({ loader: "js", contents:
      args.path === "expo-location" ? `
        export const Accuracy = { High: 4 };
        export const getCurrentPositionAsync = () => fixture.position();
        export const hasStartedLocationUpdatesAsync = () => fixture.hasStarted();
        export const startLocationUpdatesAsync = () => fixture.start();
        export const stopLocationUpdatesAsync = () => fixture.stop();
        export const hasServicesEnabledAsync = async () => true;
        export const requestForegroundPermissionsAsync = async () => ({ granted: true });
        export const getBackgroundPermissionsAsync = async () => ({ granted: true });
        export const requestBackgroundPermissionsAsync = async () => ({ granted: true });
      ` : args.path === "expo-task-manager" ? `export const defineTask = (_name, callback) => { fixture.background = callback; };`
        : args.path === "expo-secure-store" ? `export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};`
        : args.path === "react-native" ? `export const Linking = { openSettings: async () => {} };`
        : args.path === "./theme" ? `export const colors = { primary: "#007f78" };`
        : `export const driverApi = { setAvailability: async (body, signal) => { fixture.reports.push({ body, aborted: signal?.aborted }); } };`,
    }));
  } }],
});

type Service = {
  sendFreshFix: (scope: { signal: AbortSignal; current: () => boolean }) => Promise<void>;
  startTracking: (background: boolean, scope?: { current: () => boolean }) => Promise<boolean>;
  stopTracking: () => Promise<void>;
};
function fixture() {
  const state: {
    running: boolean; reports: unknown[]; events: string[];
    background: (event: unknown) => Promise<void>;
    position: () => Promise<{ coords: typeof coordinates }>;
    hasStarted: () => Promise<boolean>; start: () => Promise<void>; stop: () => Promise<void>;
  } = {
    running: false, reports: [] as unknown[], events: [] as string[],
    background: async () => {},
    position: async () => ({ coords: coordinates }),
    hasStarted: async () => state.running,
    start: async () => { state.events.push("start"); state.running = true; },
    stop: async () => { state.events.push("stop"); state.running = false; },
  };
  const service = new Function("fixture", `${bundle.outputFiles[0].text}\nreturn nativeLocationService;`)(state) as Service;
  const callback = () => state.background({ data: { locations: [{ coords: coordinates }] } });
  return { state, service, callback };
}

test("native held pickup GPS cannot report after its account/action retires", async () => {
  const { state, service } = fixture();
  const fix = deferred<{ coords: typeof coordinates }>();
  state.position = () => fix.promise;
  const caller = new AbortController(); let active = true;
  const pending = service.sendFreshFix({ signal: caller.signal, current: () => active });
  active = false; caller.abort(); fix.resolve({ coords: coordinates });
  await pending;
  assert.equal(state.reports.length, 0);
});

test("queued background fixes stay retired during and after native stop until an authorized start", async () => {
  const { state, service, callback } = fixture();
  state.running = true;
  const queried = deferred<boolean>(); const entered = deferred<void>();
  state.hasStarted = () => { entered.resolve(); return queried.promise; };
  const stopping = service.stopTracking(); await entered.promise;
  await callback(); assert.equal(state.reports.length, 0, "An old callback must not acquire a replacement account token during stop");
  queried.resolve(true); await stopping;
  await callback(); assert.equal(state.reports.length, 0, "Stopping must not reopen reporting before a new authorized start");
  state.hasStarted = async () => state.running;
  assert.equal(await service.startTracking(true, { current: () => true }), true);
  await callback(); assert.equal(state.reports.length, 1, "The next authorized start must restore ordinary background reporting");
});

test("retirement waits for an older native start before stopping it and starting the replacement", async () => {
  const { state, service, callback } = fixture();
  const began = deferred<void>(); const nativeStart = deferred<void>(); let attempts = 0; let oldActive = true;
  state.start = async () => {
    state.events.push("start-called");
    if (++attempts === 1) { began.resolve(); await nativeStart.promise; }
    state.running = true; state.events.push("start-finished");
  };
  const previous = service.startTracking(true, { current: () => oldActive });
  await began.promise; oldActive = false;
  const retired = service.stopTracking();
  const replacement = service.startTracking(true, { current: () => true });
  await callback(); assert.equal(state.reports.length, 0);
  nativeStart.resolve(); await Promise.all([previous, retired, replacement]);
  assert.deepEqual(state.events, ["start-called", "start-finished", "stop", "start-called", "start-finished"]);
  assert.equal(state.running, true);
  await callback(); assert.equal(state.reports.length, 1);
});

test("a stale queued start cannot reopen retired background reporting", async () => {
  const { state, service, callback } = fixture();
  await service.stopTracking();
  assert.equal(await service.startTracking(true, { current: () => false }), false);
  await callback();
  assert.equal(state.reports.length, 0);
  assert.deepEqual(state.events, []);
});
