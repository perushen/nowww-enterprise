/**
 * Actual native ride component and react-native-web, with synthetic adapters
 * for geocoding, session, router and HTTP transport. The API adapter is real.
 * Geocoding is native-only in SDK 57.
 * This checks UI races; it does not prove a handset, real routes or providers.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(resolve(mobile, "package.json"));
const output = resolve(mobile, "../coverage/native-ride-browser");
const shared = `
const f = window.fixture;
export class ApiError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
export default { expoConfig: { extra: { apiUrl: "http://127.0.0.1:59999" } } };
export const router = { push: (value) => f.navigation.push(value) };
export function useLocalSearchParams() { return {}; }
export function useFocusEffect(callback) { React.useEffect(callback, [callback]); }
export async function currentSession() {
  if (window.holdSession) await new Promise(resolve => { f.releaseSession = resolve; });
  return { user: { id: f.account } };
}
export async function accessToken() { return "synthetic-" + f.account; }
export const supabase = { auth: { onAuthStateChange(callback) {
  f.accountListeners.push(callback);
  return { data: { subscription: { unsubscribe() { f.accountListeners = f.accountListeners.filter(x => x !== callback); } } } };
} } };
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6;
export async function getItemAsync() { throw new Error("Native keystore is not exercised by this browser fixture"); }
export async function setItemAsync() { throw new Error("Native keystore is not exercised by this browser fixture"); }
export async function deleteItemAsync() { throw new Error("Native keystore is not exercised by this browser fixture"); }
export const Accuracy = { High: 4 };
export async function requestForegroundPermissionsAsync() { return { granted: true }; }
export async function geocodeAsync() { return [{ latitude: -30.21, longitude: 30.8 }]; }
export async function getCurrentPositionAsync() {
  if (f.holdLocation) await new Promise(resolve => { f.releaseLocation = resolve; });
  return { coords: { latitude: -30.21, longitude: 30.8 } };
}
export async function reverseGeocodeAsync() { return [{ streetNumber: "1", street: "Synthetic Road", city: "Synthetic Town" }]; }
export async function request(path, init) {
  if (path.startsWith("/api/bookings/")) {
    f.reads.push({ path, method: init.method || "GET", account: f.account });
    if (f.holdRecovery) await new Promise(resolve => { f.releaseRecovery = resolve; });
    if (f.recovery === "missing") throw new ApiError(404, "Booking not found");
    if (f.recovery === "offline") throw new ApiError(0, "Synthetic connection lost");
    if (f.recovery === "denied") throw new ApiError(403, "Booking forbidden");
    return { booking: { id: f.recovery === "wrong" ? "different-booking" : path.split("/").at(-1), type: "RIDE", status: f.recoveredStatus || "PENDING", paymentStatus: "PENDING" } };
  }
  const input = JSON.parse(init.body);
  if (path === "/api/transport/quote") {
    f.quotes.push({ input, aborted: false });
    const recorded = f.quotes.at(-1);
    init.signal?.addEventListener("abort", () => { recorded.aborted = true; });
    if (f.holdQuote) await new Promise(resolve => { f.releaseQuote = resolve; });
    return { token: "synthetic-signed-" + input.productId,
      quote: { id: f.missingReference ? undefined : "fixture-quote-" + f.quotes.length, totalCents: input.productId === "comfort" ? 23456 : 12345, route: { distanceKm: 12.3, durationMin: 18 },
        productId: input.productId, availableDrivers: f.drivers, expiresAt: Date.now() + f.expiry },
      options: [{ productId: "go", totalCents: 12345 }, { productId: "comfort", totalCents: 23456 }] };
  }
  if (path === "/api/transport/confirm") {
    if (input.confirmed !== true) throw new Error("Synthetic fixture requires explicit confirmation");
    f.confirms.push(input.token);
    if (f.holdConfirm) await new Promise(resolve => { f.releaseConfirm = resolve; });
    if (f.confirmStatus) throw new ApiError(f.confirmStatus, "Synthetic fare rejected", f.confirmCode);
    if (f.confirmError) throw new Error("Synthetic service unavailable. Try again.");
    return { bookingId: f.wrongConfirmation ? "different-booking" : "trip_fixture-quote-" + f.quotes.length, paymentStatus: "PENDING" };
  }
  throw new Error("Unexpected synthetic request: " + path);
}
export async function publicFetch() { throw new Error("Unexpected public request in synthetic ride fixture"); }
`;
const entry = `
import React from "react";
import { createRoot } from "react-dom/client";
import RideScreen from ${JSON.stringify(resolve(mobile, "app/ride.tsx"))};
let root;
const mount = () => { root = createRoot(document.getElementById("root")); root.render(React.createElement(RideScreen)); };
window.fixture.unmount = () => root.unmount();
window.fixture.remount = () => { root.unmount(); mount(); };
mount();
`;
// The fixture must exist before imported modules evaluate.
const fixtureInitial = `window.fixture = { quotes: [], confirms: [], navigation: [], reads: [], recovery: "missing", accountListeners: [], account: "synthetic-rider-a", drivers: 1, expiry: 600000 };`;
const result = await build({
  stdin: { contents: entry, resolveDir: mobile, loader: "tsx" },
  bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
  alias: {
    "react-native": dirname(require.resolve("react-native-web/package.json")),
    react: dirname(require.resolve("react/package.json")),
    "react-dom": dirname(require.resolve("react-dom/package.json")),
  },
  define: { "process.env.NODE_ENV": '"test"', "process.env.EXPO_PUBLIC_API_URL": '"http://127.0.0.1:59999"', __DEV__: "false" },
  plugins: [{ name: "synthetic-native-adapters", setup(build) {
    // Fault injection affects this isolated bundle only, never app source.
    if (process.env.NATIVE_RIDE_TIMEOUT_TRIPWIRE === "1") {
      build.onLoad({ filter: /\/app\/ride\.tsx$/ }, async args => ({
        contents: (await readFile(args.path, "utf8")).replace("awaitWithSignal(currentSession(), initialization.signal)", "currentSession()"),
        resolveDir: dirname(args.path), loader: "tsx",
      }));
    }
    build.onResolve({ filter: /^(expo-router|expo-location|expo-constants|expo-secure-store)$|^(?:\.\.\/src|\.)\/(session|request)$/ }, args => ({ path: /\/request$/.test(args.path) ? "request" : args.path, namespace: "synthetic" }));
    build.onLoad({ filter: /.*/, namespace: "synthetic" }, () => ({ contents: `import React from "react";\n${shared}`, resolveDir: mobile, loader: "js" }));
  } }],
});
const bundle = result.outputFiles[0].text;
const server = createServer((req, res) => {
  if (req.url === "/screen.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(bundle); return; }
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><p>Synthetic native ride regression — no real routes or payments</p><div id="root"></div><script>${fixtureInitial}</script><script src="/screen.js"></script></body></html>`);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.SMOKE_CHROMIUM, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const results = [];
const sourcePaths = ["mobile/app/ride.tsx", "mobile/src/api.ts", "mobile/src/ride-recovery.ts", "mobile/src/request-signal.ts", "mobile/scripts/verify-ride-browser.mjs"];
const sourceHashes = Object.fromEntries(await Promise.all(sourcePaths.map(async path => [path, createHash("sha256").update(await readFile(resolve(mobile, "..", path))).digest("hex")])));
await mkdir(output, { recursive: true });

async function fillRoute(page) {
  await page.getByRole("textbox", { name: "Pickup", exact: true }).fill("Synthetic pickup");
  await page.getByRole("textbox", { name: "Dropoff", exact: true }).fill("Synthetic destination");
}
async function fare(page) {
  await fillRoute(page);
  await page.getByRole("button", { name: "Get a fare", exact: true }).click();
  await page.getByText("Your fare", { exact: true }).waitFor();
}
async function approve(page) {
  const checkbox = page.getByRole("checkbox");
  if (await checkbox.count()) await checkbox.click();
}
const cases = [
  ["session initialization is bounded and leaves the form usable", async page => {
    await fillRoute(page);
    assert.equal(await page.getByRole("button", { name: "Get a fare", exact: true }).isDisabled(), true);
    await page.clock.runFor(15001);
    assert.equal(await page.getByRole("button", { name: "Get a fare", exact: true }).isDisabled(), false);
    assert.equal(await page.getByRole("textbox", { name: "Pickup", exact: true }).inputValue(), "Synthetic pickup");
  }, async page => {
    await page.addInitScript(() => { window.holdSession = true; });
    await page.clock.install();
  }],
  ["address edit removes the old signed fare", async page => {
    await fare(page);
    await page.getByRole("textbox", { name: "Dropoff", exact: true }).fill("Different synthetic destination");
    assert.equal(await page.getByText("Your fare", { exact: true }).count(), 0);
    await page.getByRole("button", { name: "Get a fare", exact: true }).waitFor();
  }],
  ["slow quote cannot restore a fare after editing", async page => {
    await fillRoute(page);
    await page.evaluate(() => { window.fixture.holdQuote = true; });
    await page.getByRole("button", { name: "Get a fare", exact: true }).click();
    await page.waitForFunction(() => Boolean(window.fixture.releaseQuote));
    await page.getByRole("textbox", { name: "Dropoff", exact: true }).fill("New synthetic destination");
    await page.evaluate(() => window.fixture.releaseQuote());
    await page.waitForTimeout(80);
    assert.equal(await page.getByText("Your fare", { exact: true }).count(), 0);
    assert.equal(await page.evaluate(() => window.fixture.quotes[0].aborted), true);
  }],
  ["slow location cannot replace a typed pickup", async page => {
    await page.evaluate(() => { window.fixture.holdLocation = true; });
    await page.getByRole("button", { name: "Use my location as the pickup", exact: true }).click();
    await page.waitForFunction(() => Boolean(window.fixture.releaseLocation));
    await page.getByRole("textbox", { name: "Pickup", exact: true }).fill("Typed synthetic pickup");
    await page.evaluate(() => window.fixture.releaseLocation());
    await page.waitForTimeout(80);
    assert.equal(await page.getByRole("textbox", { name: "Pickup", exact: true }).inputValue(), "Typed synthetic pickup");
  }],
  ["old quote completion cannot end a newer pending quote", async page => {
    await fillRoute(page);
    await page.evaluate(() => { window.fixture.holdQuote = true; });
    await page.getByRole("button", { name: "Get a fare", exact: true }).click();
    await page.waitForFunction(() => Boolean(window.fixture.releaseQuote));
    await page.evaluate(() => { window.fixture.releaseOldQuote = window.fixture.releaseQuote; });
    await page.getByRole("textbox", { name: "Dropoff", exact: true }).fill("New synthetic destination");
    await page.getByRole("button", { name: "Get a fare", exact: true }).click();
    await page.waitForFunction(() => window.fixture.quotes.length === 2);
    await page.evaluate(() => window.fixture.releaseOldQuote());
    await page.waitForTimeout(80);
    assert.equal(await page.getByText("Your fare", { exact: true }).count(), 0);
    // The stale request's finally must not enable another submission.
    assert.equal(await page.getByRole("button", { name: "Get a fare", exact: true }).count(), 0);
    await page.evaluate(() => window.fixture.releaseQuote());
    await page.getByText("Your fare", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.quotes[1].input.dropoff.address), "New synthetic destination");
  }],
  ["confirmation locks the reviewed route", async page => {
    await fare(page); await approve(page);
    await page.evaluate(() => { window.fixture.holdConfirm = true; });
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.waitForFunction(() => Boolean(window.fixture.releaseConfirm));
    assert.equal(await page.getByRole("textbox", { name: "Pickup", exact: true }).isEditable(), false);
    assert.equal(await page.getByRole("textbox", { name: "Dropoff", exact: true }).isEditable(), false);
    if (await page.getByRole("button", { name: "Change the trip", exact: true }).count()) {
      assert.equal(await page.getByRole("button", { name: "Change the trip", exact: true }).isDisabled(), true);
    }
    await page.evaluate(() => window.fixture.releaseConfirm());
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
  }],
  ["unknown confirmation permits only original-reference reads, not a second booking", async page => {
    await fare(page); await approve(page);
    await page.evaluate(() => { window.fixture.confirmError = true; });
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Check the original ride" }).waitFor();
    assert.equal(await page.getByText("Your fare", { exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Get a fare", exact: true }).isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("ride.pending.synthetic-rider-a"))), { quoteId: "fixture-quote-1" });
    await page.getByRole("button", { name: "Check original ride", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "not visible yet" }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
    assert.deepEqual(await page.evaluate(() => window.fixture.reads), [{ path: "/api/bookings/trip_fixture-quote-1", method: "GET", account: "synthetic-rider-a" }]);
    await page.evaluate(() => { window.fixture.recovery = "found"; });
    await page.getByRole("button", { name: "Check original ride", exact: true }).click();
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
    assert.deepEqual(await page.evaluate(() => window.fixture.navigation[0]), { pathname: "/track", params: { id: "trip_fixture-quote-1" } });
    assert.equal(await page.evaluate(() => localStorage.getItem("ride.pending.synthetic-rider-a")), null);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
  }],
  ["explicit typed rejection clears the marker and requires a newly reviewed fare", async page => {
    await fare(page); await approve(page);
    await page.evaluate(() => { window.fixture.confirmStatus = 409; window.fixture.confirmCode = "confirmation_rejected"; });
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Get a new fare" }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("ride.pending.synthetic-rider-a")), null);
    assert.equal(await page.getByRole("checkbox").count(), 0);
    await page.evaluate(() => { window.fixture.confirmStatus = null; });
    await page.getByRole("button", { name: "Get a fare", exact: true }).click();
    await page.getByText("Your fare", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Confirm ride", exact: true }).isDisabled(), true);
    await approve(page);
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
    assert.deepEqual(await page.evaluate(() => window.fixture.navigation[0]), { pathname: "/checkout", params: { bookingId: "trip_fixture-quote-2" } });
  }],
  ["reload restores an expired original reference without replaying confirmation", async page => {
    await page.clock.install();
    await page.evaluate(() => { window.fixture.expiry = 2000; });
    await fare(page); await approve(page);
    await page.evaluate(() => { window.fixture.confirmError = true; });
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Check the original ride" }).waitFor();
    await page.clock.runFor(2001);
    await page.reload();
    await page.getByRole("button", { name: "Check original ride", exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
    assert.equal(await page.evaluate(() => window.fixture.quotes.length), 0);
    assert.equal(await page.getByRole("button", { name: "Get a fare", exact: true }).isDisabled(), true);
    await page.evaluate(() => { window.fixture.recovery = "found"; window.fixture.expiry = -1; });
    await page.getByRole("button", { name: "Check original ride", exact: true }).click();
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
    assert.equal(await page.evaluate(() => window.fixture.reads[0].path), "/api/bookings/trip_fixture-quote-1");
  }],
  ["offline, denied and wrong-reference recovery preserve the obligation", async page => {
    await fare(page); await approve(page);
    await page.evaluate(() => { window.fixture.wrongConfirmation = true; });
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Check the original ride" }).waitFor();
    for (const state of ["offline", "denied", "wrong"]) {
      await page.evaluate(value => { window.fixture.recovery = value; }, state);
      await page.getByRole("button", { name: "Check original ride", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "could not verify the original ride" }).waitFor();
      assert.notEqual(await page.evaluate(() => localStorage.getItem("ride.pending.synthetic-rider-a")), null);
      assert.equal(await page.getByRole("button", { name: "Get a fare", exact: true }).isDisabled(), true);
    }
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
    assert.deepEqual(await page.evaluate(() => window.fixture.navigation), []);
  }],
  ["pending recovery is isolated by account and stale reads cannot navigate", async page => {
    await fare(page); await approve(page);
    await page.evaluate(() => { window.fixture.confirmError = true; });
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Check the original ride" }).waitFor();
    await page.evaluate(() => { window.fixture.recovery = "found"; window.fixture.holdRecovery = true; });
    await page.getByRole("button", { name: "Check original ride", exact: true }).click();
    await page.waitForFunction(() => Boolean(window.fixture.releaseRecovery));
    await page.evaluate(() => {
      window.fixture.account = "synthetic-rider-b";
      for (const listener of window.fixture.accountListeners) listener("SIGNED_IN", { user: { id: window.fixture.account } });
      window.fixture.releaseRecovery();
    });
    await page.waitForTimeout(80);
    assert.deepEqual(await page.evaluate(() => window.fixture.navigation), []);
    assert.equal(await page.getByRole("button", { name: "Check original ride", exact: true }).count(), 0);
    assert.equal(await page.getByRole("textbox", { name: "Pickup", exact: true }).inputValue(), "");
    assert.notEqual(await page.evaluate(() => localStorage.getItem("ride.pending.synthetic-rider-a")), null);
    await page.evaluate(() => {
      window.fixture.account = "synthetic-rider-a"; window.fixture.holdRecovery = false;
      for (const listener of window.fixture.accountListeners) listener("SIGNED_IN", { user: { id: window.fixture.account } });
    });
    await page.getByRole("button", { name: "Check original ride", exact: true }).waitFor();
  }],
  ["unreadable recovery storage blocks writes and can be retried", async page => {
    await page.getByRole("button", { name: "Retry recovery check", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Get a fare", exact: true }).isDisabled(), true);
    await page.evaluate(() => { localStorage.removeItem("ride.pending.synthetic-rider-a"); });
    await page.getByRole("button", { name: "Retry recovery check", exact: true }).click();
    await page.getByRole("button", { name: "Retry recovery check", exact: true }).waitFor({ state: "detached" });
    await fare(page);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
  }, async page => {
    await page.addInitScript(() => { localStorage.setItem("ride.pending.synthetic-rider-a", "not valid JSON"); });
  }],
  ["storage failure prevents confirmation until recovery can be checked", async page => {
    await fare(page); await approve(page);
    await page.evaluate(() => {
      window.fixture.originalSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) { if (key.startsWith("ride.pending.")) throw new Error("Synthetic storage denied"); return window.fixture.originalSet.call(this, key, value); };
    });
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Confirmation was not sent" }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
    await page.evaluate(() => { Storage.prototype.setItem = window.fixture.originalSet; });
    await page.getByRole("button", { name: "Retry recovery check", exact: true }).click();
    await page.getByRole("button", { name: "Retry recovery check", exact: true }).waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
  }],
  ["quote without its opaque reference cannot be confirmed", async page => {
    await page.evaluate(() => { window.fixture.missingReference = true; });
    await fare(page); await approve(page);
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "no recovery reference" }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("ride.pending.synthetic-rider-a")), null);
  }],
  ["account switch drops signed fare and old fields", async page => {
    await fare(page);
    await page.evaluate(() => { window.fixture.account = "synthetic-rider-b"; for (const listener of window.fixture.accountListeners) listener("SIGNED_IN", { user: { id: window.fixture.account } }); });
    await page.waitForTimeout(80);
    assert.equal(await page.getByText("Your fare", { exact: true }).count(), 0);
    assert.equal(await page.getByRole("textbox", { name: "Pickup", exact: true }).inputValue(), "");
  }],
  ["account switch prevents an older confirmation from navigating", async page => {
    await fare(page); await approve(page);
    await page.evaluate(() => { window.fixture.holdConfirm = true; });
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.waitForFunction(() => Boolean(window.fixture.releaseConfirm));
    await page.evaluate(() => {
      window.fixture.account = "synthetic-rider-b";
      for (const listener of window.fixture.accountListeners) listener("SIGNED_IN", { user: { id: window.fixture.account } });
      window.fixture.releaseConfirm();
    });
    await page.waitForTimeout(80);
    assert.deepEqual(await page.evaluate(() => window.fixture.navigation), []);
    assert.equal(await page.getByRole("textbox", { name: "Pickup", exact: true }).inputValue(), "");
  }],
  ["leaving the screen suppresses a pending confirmation response", async page => {
    await fare(page); await approve(page);
    await page.evaluate(() => { window.fixture.holdConfirm = true; });
    await page.getByRole("button", { name: "Confirm ride", exact: true }).click();
    await page.waitForFunction(() => Boolean(window.fixture.releaseConfirm));
    await page.evaluate(() => { window.fixture.unmount(); window.fixture.releaseConfirm(); });
    await page.waitForTimeout(80);
    assert.deepEqual(await page.evaluate(() => window.fixture.navigation), []);
  }],
  ["no available General cannot be confirmed", async page => {
    await page.evaluate(() => { window.fixture.drivers = 0; });
    await fare(page);
    assert.equal(await page.getByRole("button", { name: "Confirm ride", exact: true }).count(), 0);
    await page.getByText(/No General is available/).waitFor();
    await page.getByRole("button", { name: "Refresh fare", exact: true }).waitFor();
  }],
  ["expired quote asks for a new fare without confirmation", async page => {
    await page.evaluate(() => { window.fixture.expiry = -1; });
    await fare(page);
    await page.getByText(/fare has expired/).waitFor();
    assert.equal(await page.getByRole("button", { name: "Confirm ride", exact: true }).count(), 0);
    assert.deepEqual(await page.evaluate(() => window.fixture.confirms), []);
  }],
  ["ride tier uses server comparison fare then requests its own signed quote", async page => {
    await fare(page);
    const comfort = page.getByRole("button", { name: /nowww Comfort/ });
    assert.match(await comfort.innerText(), /R 234\.56/);
    await comfort.click();
    assert.equal(await page.getByText("Your fare", { exact: true }).count(), 0);
    await page.getByRole("button", { name: "Get a fare", exact: true }).click();
    await page.getByText("Your fare", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.quotes.at(-1).input.productId), "comfort");
    assert.equal(await page.evaluate(() => window.fixture.quotes.at(-1).input.service), "RIDE");
    await page.getByText("R 234.56", { exact: true }).waitFor();
  }],
];
try {
  for (const scheme of ["light", "dark"]) {
    for (const [name, run, setup] of cases) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
      const page = await context.newPage();
      page.setDefaultTimeout(3000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
      try {
        if (setup) await setup(page);
        await page.goto(base); await page.getByRole("textbox", { name: "Pickup", exact: true }).waitFor();
        const appearance = await page.getByText("Safe rides with smart matching.", { exact: true }).evaluate(element => ({
          muted: getComputedStyle(element).color,
          surface: getComputedStyle(document.querySelector("#root > div")).backgroundColor,
        }));
        assert.deepEqual(appearance, scheme === "light" ? { muted: "rgb(89, 101, 110)", surface: "rgb(246, 247, 249)" } : { muted: "rgb(168, 180, 190)", surface: "rgb(16, 20, 24)" });
        await run(page); assert.deepEqual(errors, []);
        results.push({ name, scheme, passed: true });
        console.log(`PASS ${scheme}: ${name}`);
      } catch (error) {
        results.push({ name, scheme, passed: false, error: String(error.message).split("\n")[0] });
        console.error(`FAIL ${scheme}: ${name}: ${String(error.message).split("\n")[0]}`);
      }
      await page.screenshot({ path: resolve(output, `${scheme}-${results.length}.png`), fullPage: true });
      await context.close();
    }
  }
} finally {
  await browser.close(); await new Promise(resolve => server.close(resolve));
  await writeFile(resolve(output, "report.json"), JSON.stringify({ sourceHashes, synthetic: true, handsetOrProvidersVerified: false, complete: results.length === cases.length * 2, cases: results }, null, 2));
}
if (results.some(result => !result.passed) || results.length !== cases.length * 2) process.exitCode = 1;
