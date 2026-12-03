/** Actual native Noah screen, hook and API adapter rendered through RN-web.
 * All auth, HTTP and navigation are controlled fixtures; no handset/provider claim. */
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
const output = resolve(mobile, "../coverage/native-noah-browser");
const sourcePaths = ["mobile/metro.config.js", "mobile/app/noah.tsx", "mobile/app/index.tsx", "mobile/src/useNoah.ts", "mobile/src/NoahAnswer.tsx", "mobile/src/api.ts", "mobile/src/request.ts", "mobile/src/noah-recovery.ts", "mobile/scripts/verify-noah-browser.mjs", "lib/noah/research.ts", "lib/noah/opening-hours.ts", "lib/noah/task-state.ts", "lib/noah/privacy.ts", "lib/noah-context.ts"];
const sourceHashes = Object.fromEntries(await Promise.all(sourcePaths.map(async path => [path, createHash("sha256").update(await readFile(resolve(mobile, "..", path))).digest("hex")])));
const adapters = `
import React from "react";
const f = window.fixture;
export class ApiError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
export const router = { push: value => f.navigation.push(value) };
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6;
export async function getItemAsync() { throw new Error("Native keystore is not exercised by this browser fixture"); }
export async function setItemAsync() { throw new Error("Native keystore is not exercised by this browser fixture"); }
export async function deleteItemAsync() { throw new Error("Native keystore is not exercised by this browser fixture"); }
export function Link({ children }) { return children; }
export async function requestForegroundPermissionsAsync() { return { status: "denied" }; }
export async function getCurrentPositionAsync() { throw new Error("No native location in this browser fixture"); }
export async function reverseGeocodeAsync() { return []; }
export function useLocalSearchParams() { return {}; }
export function useFocusEffect(callback) {
  React.useEffect(() => { const cleanup = callback(); f.blur = cleanup; f.focus = callback; return cleanup; }, [callback]);
}
export async function currentSession() { return { user: { id: f.account } }; }
export async function accessToken() { return "synthetic-" + f.account; }
export const supabase = { auth: { onAuthStateChange(callback) { f.listeners.push(callback); return { data: { subscription: { unsubscribe() { f.listeners = f.listeners.filter(x => x !== callback); } } } }; } } };
export function Feather({ name, color, size }) { return React.createElement("span", { "aria-hidden": true, style: { color, fontSize: size } }, name === "square" ? "■" : name === "plus" ? "+" : "↗"); }
export default { expoConfig: { extra: { apiUrl: "http://127.0.0.1:59999" } } };
export async function publicFetch(path, init) {
  f.asks.push({ path, body: JSON.parse(init.body), authorization: init.headers.Authorization });
  if (f.holdAnswer) await new Promise(resolve => { f.releaseAnswer = resolve; });
  if (f.failAnswer) throw new Error("Synthetic network unavailable. Try again.");
  return { ok: true, json: async () => structuredClone(f.answer) };
}
export async function request(path, init) {
  if (path.startsWith("/api/bookings/")) {
    f.statusReads.push({ path, method: init.method || "GET" });
    if (f.holdRecovery) await new Promise(resolve => { f.releaseRecovery = resolve; });
    if (f.recovery === "missing") throw new ApiError(404, "Booking not found");
    return { booking: { id: f.recovery === "wrong" ? "another-booking" : "noah_fixture-quote", status: "PENDING", paymentStatus: "PENDING" } };
  }
  if (path === "/api/agent/quote") {
    f.quotes.push(JSON.parse(init.body));
    if (f.holdQuote) await new Promise(resolve => { f.releaseQuote = resolve; });
    return { token: "synthetic-signed-quote", quote: { id: "fixture-quote", merchant: "Fixture shop", items: [{ name: "Fixture bread", quantity: 2, unitCents: 2000 }], totalCents: 4000, expiresAt: Date.now() + f.expiry } };
  }
  if (path === "/api/agent/confirm") {
    f.confirms.push(JSON.parse(init.body));
    if (f.holdConfirm) await new Promise(resolve => { f.releaseConfirm = resolve; });
    if (f.confirmStatus) throw new ApiError(f.confirmStatus, f.confirmCode ? "Quote expired." : "Synthetic older deployment rejected confirmation without a typed code", f.confirmCode);
    if (f.failConfirm) throw new Error("Synthetic timeout after submission");
    return { bookingId: f.wrongConfirmation ? "different-booking" : "noah_fixture-quote", paymentStatus: "PENDING" };
  }
  throw new Error("Unexpected fixture call " + path);
}`;
const result = await build({
  stdin: { contents: `import React from "react"; import { createRoot } from "react-dom/client"; import { askNoah } from ${JSON.stringify(resolve(mobile, "src/api.ts"))}; window.fixture.askDirect = askNoah; import NoahScreen from ${JSON.stringify(resolve(mobile, "app/noah.tsx"))}; import HomeScreen from ${JSON.stringify(resolve(mobile, "app/index.tsx"))}; let root; const mount = () => { root = createRoot(document.getElementById("root")); root.render(React.createElement(location.pathname === "/home" ? HomeScreen : NoahScreen)); }; window.fixture.remount = () => { root.unmount(); mount(); }; mount();`, resolveDir: mobile, loader: "tsx" },
  bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
  alias: { "react-native": dirname(require.resolve("react-native-web/package.json")), react: dirname(require.resolve("react/package.json")), "react-dom": dirname(require.resolve("react-dom/package.json")) },
  define: { "process.env.NODE_ENV": '"test"', "process.env.EXPO_PUBLIC_API_URL": '"http://127.0.0.1:59999"', __DEV__: "false" },
  loader: { ".png": "dataurl" },
  plugins: [{ name: "controlled-noah-transport", setup(b) {
    b.onResolve({ filter: /^(expo-router|expo-location|expo-constants|expo-secure-store|@expo\/vector-icons)$|^\.\/session$|^\.\/request$/ }, args => ({ path: args.path, namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: adapters, resolveDir: mobile, loader: "js" }));
  } }],
});
// Generate the public DTOs through the actual shared server services. No provider
// is contacted: the fixture explicitly supplies the disabled retrieval state.
const serverRequire = createRequire(resolve(mobile, "../package.json"));
serverRequire("tsx/cjs");
const { researchNoah } = serverRequire(resolve(mobile, "../lib/noah/research.ts"));
const { deriveNoahTaskState, taskStateForAnswer } = serverRequire(resolve(mobile, "../lib/noah/task-state.ts"));
const { NOAH_HISTORY_LIMIT } = serverRequire(resolve(mobile, "../lib/noah-context.ts"));
const fixtureProduct = { id: "fixture-bread", name: "Fixture bread", priceCents: 2000, priceConfirmed: true, vendorId: "fixture-shop", merchant: "Fixture shop" };
const serverResearch = await researchNoah({ query: "What's open now?", kind: "open_now", area: "Fixture town", branches: [{ id: "branch", name: "Fixture shop branch" }] }, { providerState: () => "disabled" });
const serverTask = taskStateForAnswer(deriveNoahTaskState({ message: "Bread basket", history: [] }), { products: [fixtureProduct], picks: [{ productId: "fixture-bread", quantity: 2 }] });
assert.equal(serverResearch.cards[0].openingHours.status, "unknown");
assert.equal(serverResearch.cards[0].orderEligibility.status, "unknown");
assert.equal(serverTask.status, "awaiting_review");
const serverKnownResearch = await researchNoah({ query: "What's open now?", kind: "open_now", area: "Fixture town", branches: [{ id: "known-branch", name: "Fixture published branch", proposalOnly: true, hours: { source: "official_branch", sourceUrl: "https://example.invalid/published-branch", asOf: "2026-10-19T07:00:00.000Z", retrievedAt: "2026-10-19T07:30:00.000Z", validUntil: "2026-10-20T07:00:00.000Z", weekly: { 1: [{ open: "09:00", close: "17:00" }] } } }] }, { providerState: () => "disabled", now: () => new Date("2026-10-19T08:00:00.000Z") });
assert.equal(serverKnownResearch.cards[0].openingHours.status, "open");
assert.equal(serverKnownResearch.cards[0].orderEligibility.status, "unavailable");
const initial = `window.fixture = ${JSON.stringify({ account: "account-a", navigation: [], listeners: [], asks: [], quotes: [], confirms: [], statusReads: [], recovery: "missing", expiry: 600000, answer: { reply: "Fixture response", products: [fixtureProduct], picks: [{ productId: "fixture-bread", quantity: 2 }], taskState: serverTask, research: serverResearch } })};`;

const fontNames = ["400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold"];
const fonts = Object.fromEntries(await Promise.all(fontNames.map(async name => [name, await readFile(resolve(mobile, `node_modules/@expo-google-fonts/outfit/${name}/Outfit_${name}.ttf`))])));
const fontCss = fontNames.map(name => `@font-face{font-family:"Outfit_${name}";src:url("/fonts/${name}")}`).join("");
const server = createServer((req, res) => {
  if (req.url?.startsWith("/native-confirmation-error")) {
    const typed = req.url.includes("typed=true");
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Quote expired.", ...(typed ? { code: "confirmation_rejected" } : {}) })); return;
  }
  if (req.url?.startsWith("/fonts/")) { const font = fonts[req.url.slice(7)]; if (font) { res.writeHead(200, { "Content-Type": "font/ttf" }); res.end(font); return; } }
  if (req.url === "/screen.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(result.outputFiles[0].text); return; }
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end(`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${fontCss}html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}</style><div id="root"></div><script>${initial}</script><script src="/screen.js"></script></html>`);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
// Exercise the actual shared request parser, beyond the component's injected
// transport. Both errors come from this script's real loopback HTTP server.
const requestBundle = await build({
  stdin: { contents: `export * from ${JSON.stringify(resolve(mobile, "src/request.ts"))};`, resolveDir: mobile },
  bundle: true, write: false, platform: "node", format: "iife", globalName: "nativeRequestService",
  plugins: [{ name: "local-error-response-contract", setup(b) {
    b.onResolve({ filter: /^\.\/(session|api-base)$/ }, args => ({ path: args.path, namespace: "request-fixture" }));
    b.onLoad({ filter: /.*/, namespace: "request-fixture" }, args => ({ loader: "js", contents: args.path === "./api-base" ? "export const API_BASE = fixture.base;" : "export const accessToken = async () => 'synthetic-fixture-token';" }));
  } }],
});
const actualRequests = new Function("fixture", `${requestBundle.outputFiles[0].text}\nreturn nativeRequestService;`)({ base });
for (const typed of [false, true]) {
  await assert.rejects(actualRequests.request(`/native-confirmation-error?typed=${typed}`), error => error instanceof actualRequests.ApiError && error.status === 409 && error.code === (typed ? "confirmation_rejected" : undefined));
}
console.log("PASS actual request parser preserves typed and untyped 409 contracts");
const browser = await chromium.launch({ executablePath: process.env.SMOKE_CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
await mkdir(output, { recursive: true });
const results = [];
async function send(page, message = "Bread please") {
  await page.getByRole("textbox", { name: "Message Noah", exact: true }).fill(message);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
}
async function changeAccount(page, account = "account-b") {
  await page.evaluate(account => { const f = window.fixture; f.account = account; f.listeners.forEach(listener => listener("SIGNED_IN", { user: { id: f.account } })); }, account);
}
async function waitFixture(page, key) { await page.waitForFunction(key => Boolean(window.fixture[key]), key); }
async function uncertainOrder(page) {
  await send(page); await page.getByRole("button", { name: "Price this basket", exact: true }).click();
  await page.evaluate(() => { window.fixture.failConfirm = true; });
  await page.getByRole("button", { name: "Place this order", exact: true }).click();
  await page.getByText(/We could not verify confirmation/).waitFor();
}
const cases = [
  ["a mismatched confirmation reference preserves recovery without checkout navigation", async page => {
    await send(page); await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    await page.evaluate(() => { window.fixture.wrongConfirmation = true; });
    await page.getByRole("button", { name: "Place this order", exact: true }).click();
    await page.getByText(/We could not verify confirmation/).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.navigation.length), 0);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("noah.pending.account-a"))), { quoteId: "fixture-quote" });
  }],
  ["failed recovery cleanup keeps the marker until authoritative recovery clears it", async page => {
    await send(page); await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    await page.evaluate(() => { window.fixture.failRecoveryClear = true; });
    await page.getByRole("button", { name: "Place this order", exact: true }).click();
    await page.getByText(/We could not verify confirmation/).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.navigation.length), 0);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("noah.pending.account-a"))), { quoteId: "fixture-quote" });
    await page.evaluate(() => { window.fixture.failRecoveryClear = false; window.fixture.recovery = "found"; });
    await page.getByRole("button", { name: "Check original request", exact: true }).click();
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
    assert.equal(await page.evaluate(() => localStorage.getItem("noah.pending.account-a")), null);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
  }],
  ["recovery persistence failure blocks confirmation before any write and permits explicit retry", async page => {
    await send(page); await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    await page.evaluate(() => { window.fixture.failRecoveryWrite = true; });
    await page.getByRole("button", { name: "Place this order", exact: true }).click();
    await page.getByText(/We could not save this order's recovery reference/).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
    await page.evaluate(() => { window.fixture.failRecoveryWrite = false; });
    await page.getByRole("button", { name: "Place this order", exact: true }).click();
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
    assert.equal(await page.evaluate(() => localStorage.getItem("noah.pending.account-a")), null);
  }],
  ["unmount and remount restore the exact unresolved request and preserve a 404 lock", async page => {
    await uncertainOrder(page);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("noah.pending.account-a"))), { quoteId: "fixture-quote" });
    await page.evaluate(() => window.fixture.remount());
    await page.getByRole("button", { name: "Check original request", exact: true }).waitFor();
    await page.getByRole("button", { name: "Check original request", exact: true }).click();
    await page.getByText(/The original order is not visible yet/).waitFor();
    await send(page, "Another bread basket");
    await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    assert.equal(await page.evaluate(() => window.fixture.quotes.length), 1);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("noah.pending.account-a"))), { quoteId: "fixture-quote" });
  }],
  ["a new document restores the unresolved lock before another basket can be priced", async page => {
    await uncertainOrder(page); await page.reload();
    await page.getByRole("button", { name: "Check original request", exact: true }).waitFor();
    await send(page, "Fresh basket after restart");
    await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    assert.equal(await page.evaluate(() => window.fixture.quotes.length), 0);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
    await page.evaluate(() => { window.fixture.recovery = "found"; });
    await page.getByRole("button", { name: "Check original request", exact: true }).click();
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
    assert.equal(await page.evaluate(() => localStorage.getItem("noah.pending.account-a")), null);
    assert.equal(await page.evaluate(() => window.fixture.navigation[0].pathname), "/track");
  }],
  ["a different account cannot see an old marker and its owner recovers it on return", async page => {
    await uncertainOrder(page); await changeAccount(page);
    await page.getByRole("textbox", { name: "Message Noah", exact: true }).fill("Account B draft");
    assert.equal(await page.getByRole("button", { name: "Check original request", exact: true }).count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("noah.pending.account-b")), null);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("noah.pending.account-a"))), { quoteId: "fixture-quote" });
    await changeAccount(page, "account-a");
    await page.getByRole("button", { name: "Check original request", exact: true }).waitFor();
    assert.equal(await page.getByRole("textbox", { name: "Message Noah", exact: true }).inputValue(), "");
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
  }],
  ["failed recovery storage reads keep actions disabled until an explicit successful check", async page => {
    await page.evaluate(() => { window.fixture.failRecoveryRead = true; window.fixture.remount(); });
    await page.getByText(/We could not read pending-request recovery/).waitFor();
    await page.getByRole("textbox", { name: "Message Noah", exact: true }).fill("Do not send yet");
    assert.equal(await page.getByRole("button", { name: "Send message", exact: true }).isDisabled(), true);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
    await page.evaluate(() => { window.fixture.failRecoveryRead = false; });
    await page.getByRole("button", { name: "Retry recovery check", exact: true }).click();
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await page.getByText("Fixture response", { exact: true }).waitFor();
  }],
  ...[409, 401, 403].map(status => [`${status} confirmation rejection preserves the original request until owned recovery`, async page => {
    await send(page); await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    await page.evaluate(status => { window.fixture.confirmStatus = status; window.fixture.confirmCode = "confirmation_rejected"; }, status);
    await page.getByRole("button", { name: "Place this order", exact: true }).click();
    await page.getByText(/We could not verify confirmation/).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
    assert.equal(await page.evaluate(() => window.fixture.quotes.length), 1);
    await page.getByRole("button", { name: "Check original request", exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("noah.pending.account-a"))), { quoteId: "fixture-quote" });
    await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    assert.equal(await page.evaluate(() => window.fixture.quotes.length), 1);
    await page.getByRole("button", { name: "Check original request", exact: true }).click();
    await page.getByText(/The original order is not visible yet/).waitFor();
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("noah.pending.account-a"))), { quoteId: "fixture-quote" });
    await page.evaluate(() => { window.fixture.recovery = "found"; });
    await page.getByRole("button", { name: "Check original request", exact: true }).click();
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
    assert.equal(await page.evaluate(() => localStorage.getItem("noah.pending.account-a")), null);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
  }]),
  ["untyped 409 confirmation stays ambiguous without another quote or write", async page => {
    await page.evaluate(() => { window.fixture.confirmStatus = 409; }); await uncertainOrder(page);
    await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    assert.equal(await page.evaluate(() => window.fixture.quotes.length), 1);
    await page.getByRole("button", { name: "Check original request", exact: true }).click();
    await page.getByText(/The original order is not visible yet/).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
    assert.equal(await page.evaluate(() => window.fixture.navigation.length), 0);
  }],
  ["shared task history retains earlier instructions beyond six turns", async page => {
    assert.equal(NOAH_HISTORY_LIMIT, 24);
    for (let index = 0; index < 9; index++) {
      await send(page, index ? `Follow-up ${index}` : "Keep the budget under R600");
      await page.waitForFunction(count => window.fixture.asks.length === count, index + 1);
      await page.getByRole("button", { name: "Send message", exact: true }).waitFor();
    }
    const history = await page.evaluate(() => window.fixture.asks.at(-1).body.history);
    assert.equal(history.length, 8);
    assert.deepEqual(history[0], { role: "user", content: "Keep the budget under R600" });
    assert.ok(history.every(turn => turn.role === "user"));
  }],
  ["chat and task-summary privacy redaction preserves structured product IDs", async page => {
    const pan = "4111111111111111";
    await page.evaluate(value => {
      window.fixture.answer.reply = `Private echo ${value}`;
      window.fixture.answer.taskState.summary = `Email test@example.invalid; card ${value}`;
      window.fixture.answer.products[0].id = value;
      window.fixture.answer.picks[0].productId = value;
    }, pan);
    await send(page, `Email test@example.invalid; password hunter2; call +27821234567; card ${pan}; SKU${pan}`);
    await page.getByText(/Private echo \[payment number removed\]/).waitFor();
    const text = await page.locator("body").innerText();
    for (const raw of [pan, "test@example.invalid", "hunter2", "+27821234567"]) assert.ok(!text.includes(raw), `Private value reached rendered chat: ${raw}`);
    const first = await page.evaluate(() => window.fixture.asks[0].body);
    for (const raw of [pan, "test@example.invalid", "hunter2", "+27821234567"]) assert.ok(!JSON.stringify(first).includes(raw), "Private value reached the request");
    await send(page, "Continue"); await page.waitForFunction(() => window.fixture.asks.length === 2);
    const followup = await page.evaluate(() => window.fixture.asks[1].body);
    assert.ok(!JSON.stringify(followup.history).includes(pan));
    await page.getByRole("button", { name: "Price this basket", exact: true }).last().click();
    await page.waitForFunction(() => window.fixture.quotes.length === 1);
    assert.equal(await page.evaluate(() => window.fixture.quotes[0].items[0].productId), pan);
    await page.goto(`${base}/home`);
    const homeComposer = page.getByRole("textbox", { name: "Tell Noah what you need", exact: true });
    await homeComposer.fill(`My card ${pan} email test@example.invalid`);
    await page.getByRole("button", { name: "Start planning with Noah", exact: true }).click();
    await page.getByText("Fixture response", { exact: true }).waitFor();
    assert.ok(!(await homeComposer.inputValue()).includes(pan));
    assert.ok(!(await page.locator("body").innerText()).includes("test@example.invalid"));
    assert.ok(!JSON.stringify(await page.evaluate(() => window.fixture.asks[0].body)).includes(pan));
  }],
  ["read-only original-request recovery keeps 404 and mismatched results locked", async page => {
    await uncertainOrder(page);
    await page.getByRole("button", { name: "Check original request", exact: true }).click();
    await page.getByText(/The original order is not visible yet/).waitFor();
    await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    assert.equal(await page.evaluate(() => window.fixture.quotes.length), 1);
    await page.evaluate(() => { window.fixture.recovery = "wrong"; });
    await page.getByRole("button", { name: "Check original request", exact: true }).click();
    await page.getByText(/We could not verify the original order yet/).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.navigation.length), 0);
    await page.evaluate(() => { window.fixture.recovery = "found"; });
    await page.getByRole("button", { name: "Check original request", exact: true }).click();
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
    assert.deepEqual(await page.evaluate(() => window.fixture.navigation[0]), { pathname: "/track", params: { id: "noah_fixture-quote" } });
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
    assert.ok((await page.evaluate(() => window.fixture.statusReads)).every(read => read.method === "GET" && read.path === "/api/bookings/noah_fixture-quote"));
  }],
  ["account changes retire a late original-request recovery", async page => {
    await uncertainOrder(page);
    await page.evaluate(() => { window.fixture.recovery = "found"; window.fixture.holdRecovery = true; });
    await page.getByRole("button", { name: "Check original request", exact: true }).click(); await waitFixture(page, "releaseRecovery");
    await changeAccount(page); await page.evaluate(() => window.fixture.releaseRecovery()); await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => window.fixture.navigation.length), 0);
    assert.equal(await page.getByRole("button", { name: "Check original request", exact: true }).count(), 0);
  }],
  ["focus loss retires a late original-request recovery", async page => {
    await uncertainOrder(page);
    await page.evaluate(() => { window.fixture.recovery = "found"; window.fixture.holdRecovery = true; });
    await page.getByRole("button", { name: "Check original request", exact: true }).click(); await waitFixture(page, "releaseRecovery");
    await page.evaluate(() => { window.fixture.blur(); window.fixture.releaseRecovery(); }); await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => window.fixture.navigation.length), 0);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
  }],
  ["connection loss keeps the user turn recoverable without duplicates", async page => {
    await page.evaluate(() => { window.fixture.failAnswer = true; }); await send(page);
    await page.getByText("Synthetic network unavailable. Try again.", { exact: true }).waitFor();
    await page.evaluate(() => { window.fixture.failAnswer = false; });
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.getByText("Fixture response", { exact: true }).waitFor();
    assert.equal(await page.getByText("Bread please", { exact: true }).count(), 1);
    assert.equal(await page.evaluate(() => window.fixture.asks.length), 2);
  }],
  ["home draft clears before another account can send it", async page => {
    await page.goto(`${base}/home`);
    const composer = page.getByRole("textbox", { name: "Tell Noah what you need", exact: true });
    await composer.fill("Account A home draft"); await changeAccount(page);
    assert.equal(await composer.inputValue(), "");
    assert.equal(await page.evaluate(() => window.fixture.asks.length), 0);
    await composer.fill("x".repeat(2001));
    await page.getByRole("button", { name: "Start planning with Noah", exact: true }).click();
    await page.getByText("Enter a request of up to 2,000 characters.", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.asks.length), 0, "Oversized requests were silently truncated");
  }],
  ["published hours retain sources and never imply NOWWW eligibility", async page => {
    await page.evaluate(research => { window.fixture.answer.research = research; }, serverKnownResearch);
    await send(page, "Which branch is open?");
    await page.getByText("Hours: open now · South Africa time", { exact: true }).waitFor();
    await page.getByText("09:00–17:00", { exact: true }).waitFor();
    await page.getByText(`NOWWW ordering: unavailable. ${serverKnownResearch.cards[0].orderEligibility.reason}`, { exact: true }).waitFor();
    const source = page.getByRole("link", { name: "Source for Fixture published branch", exact: true });
    await source.waitFor();
    assert.equal(await page.getByText(/Retrieved: not retrieved/).count(), 0);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
  }],
  ["research uncertainty, task summary and signed itemized review", async page => {
    await send(page); await page.getByText("Hours: unknown · South Africa time", { exact: true }).waitFor();
    await page.getByText(`NOWWW ordering: needs validation. ${serverResearch.cards[0].orderEligibility.reason}`, { exact: true }).waitFor();
    await page.getByText("Retrieved: not retrieved. Source updated: unknown.", { exact: true }).waitFor();
    await page.getByText(serverTask.summary, { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
    await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    await page.getByText("2 × Fixture bread · R 40.00", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
    await page.evaluate(() => document.fonts.ready);
    const theme = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    await page.screenshot({ path: resolve(output, `${theme}-research.png`) });
    await page.getByRole("button", { name: "Place this order", exact: true }).click();
    await page.waitForFunction(() => window.fixture.navigation.length === 1);
    assert.deepEqual(await page.evaluate(() => window.fixture.confirms), [{ token: "synthetic-signed-quote", confirmed: true }]);
    assert.equal(await page.evaluate(() => window.fixture.navigation[0].pathname), "/checkout");
  }],
  ["Unicode dialogue stays within the real HTTP request body limit", async page => {
    await page.evaluate(async () => {
      const history = Array.from({ length: 24 }, () => "漢".repeat(2000));
      const conversation = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "漢".repeat(2000) }));
      await window.fixture.askDirect("Continue the meal plan", history, undefined, conversation);
    });
    const payload = await page.evaluate(() => window.fixture.asks[0].body);
    assert.ok(new TextEncoder().encode(JSON.stringify(payload)).byteLength <= 60000);
    assert.ok(payload.history.length > 0);
    assert.ok(payload.conversation.length >= 2);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
  }],
  ["structured recipe context and editable basket quantities", async page => {
    await page.evaluate(() => {
      window.fixture.answer.recipe = { title: "Synthetic bread supper", servings: 4, ingredients: [{ name: "Bread", amount: 2, unit: "loaves" }], steps: ["Slice and serve."], missingIngredients: [] };
    });
    await send(page, "A bread supper recipe for four");
    await page.getByText("Synthetic bread supper", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Increase Fixture bread", exact: true }).click();
    await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    assert.equal(await page.evaluate(() => window.fixture.quotes.at(-1).items[0].quantity), 3);
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 0);
    await send(page, "Add those ingredients for eight instead");
    await page.waitForFunction(() => window.fixture.asks.length === 2);
    const conversation = await page.evaluate(() => window.fixture.asks[1].body.conversation);
    assert.equal(conversation[1].role, "assistant");
    assert.match(conversation[1].content, /Synthetic bread supper/);
    assert.match(conversation[1].content, /servings.*4/);
  }],
  ["follow-up history and account-bound authentication", async page => {
    await send(page, "Curry for eight"); await page.getByText("Fixture response", { exact: true }).waitFor();
    await send(page, "Make it six");
    await page.waitForFunction(() => window.fixture.asks.length === 2);
    const ask = await page.evaluate(() => window.fixture.asks[1]);
    assert.deepEqual(ask.body.history, [{ role: "user", content: "Curry for eight" }]);
    assert.equal(ask.authorization, "Bearer synthetic-account-a");
  }],
  ["stop retires a slow answer and retry preserves one user turn", async page => {
    await page.evaluate(() => { window.fixture.holdAnswer = true; }); await send(page);
    await waitFixture(page, "releaseAnswer");
    await page.getByRole("button", { name: "Stop waiting for response", exact: true }).click();
    await page.evaluate(() => window.fixture.releaseAnswer());
    await page.waitForTimeout(80);
    assert.equal(await page.getByText("Fixture response", { exact: true }).count(), 0);
    await page.evaluate(() => { window.fixture.holdAnswer = false; });
    await page.getByRole("button", { name: "Try again", exact: true }).click(); await page.getByText("Fixture response", { exact: true }).waitFor();
    assert.equal(await page.getByText("Bread please", { exact: true }).count(), 1);
    assert.equal(await page.evaluate(() => window.fixture.asks.length), 2);
  }],
  ["account change clears composer and retires late answer", async page => {
    await page.evaluate(() => { window.fixture.holdAnswer = true; }); await send(page, "Account A private request");
    await waitFixture(page, "releaseAnswer");
    await page.getByRole("textbox", { name: "Message Noah", exact: true }).fill("Account A unsent draft");
    await changeAccount(page); await page.evaluate(() => window.fixture.releaseAnswer());
    await page.waitForTimeout(80);
    assert.equal(await page.getByRole("textbox", { name: "Message Noah", exact: true }).inputValue(), "");
    assert.equal(await page.getByText("Account A private request", { exact: true }).count(), 0);
    assert.equal(await page.getByText("Fixture response", { exact: true }).count(), 0);
  }],
  ["focus loss retires a late signed quote", async page => {
    await send(page); await page.getByText("Fixture response", { exact: true }).waitFor();
    await page.evaluate(() => { window.fixture.holdQuote = true; });
    await page.getByRole("button", { name: "Price this basket", exact: true }).click(); await waitFixture(page, "releaseQuote");
    await page.evaluate(() => { window.fixture.blur(); window.fixture.releaseQuote(); }); await page.waitForTimeout(80);
    assert.equal(await page.getByRole("button", { name: "Place this order", exact: true }).count(), 0);
  }],
  ["account change during confirmation prevents checkout navigation", async page => {
    await send(page); await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    await page.getByRole("button", { name: "Place this order", exact: true }).waitFor();
    await page.evaluate(() => { window.fixture.holdConfirm = true; });
    await page.getByRole("button", { name: "Place this order", exact: true }).click(); await waitFixture(page, "releaseConfirm");
    await changeAccount(page); await page.evaluate(() => window.fixture.releaseConfirm()); await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => window.fixture.navigation.length), 0);
    assert.equal(await page.getByText("Fixture bread", { exact: true }).count(), 0);
  }],
  ["uncertain confirmation directs recovery without retrying", async page => {
    await send(page); await page.getByRole("button", { name: "Price this basket", exact: true }).click();
    await page.evaluate(() => { window.fixture.failConfirm = true; });
    await page.getByRole("button", { name: "Place this order", exact: true }).click();
    await page.getByText(/We could not verify confirmation/).waitFor();
    await page.getByRole("link", { name: "Check my orders", exact: true }).click();
    assert.equal(await page.evaluate(() => window.fixture.confirms.length), 1);
    assert.equal(await page.evaluate(() => window.fixture.navigation[0]), "/orders");
  }],
  ["long replies preserve reading position and offer a latest-message jump", async page => {
    await page.evaluate(() => { window.fixture.answer.reply = Array.from({ length: 60 }, (_, i) => "Long answer paragraph " + i + ". Read this at your own pace.").join("\n\n"); });
    await send(page); await page.getByText(/Long answer paragraph 59/).waitFor();
    const thread = page.getByLabel("Conversation messages", { exact: true });
    await thread.evaluate(node => { node.scrollTop = 100; node.dispatchEvent(new Event("scroll")); });
    await page.waitForTimeout(150);
    await page.getByRole("button", { name: "Price this basket", exact: true }).evaluate(node => node.click());
    await page.getByText("2 × Fixture bread · R 40.00", { exact: true }).waitFor();
    const position = await thread.evaluate(node => node.scrollTop);
    assert.ok(position < 500, "An expanding quote pushed the reader to the bottom");
    await page.getByRole("button", { name: "Show latest messages", exact: true }).click();
    await page.waitForTimeout(350);
    assert.ok(await thread.evaluate(node => node.scrollTop > 500), "Latest-message control did not jump to the bottom");
  }],
];
try {
  for (const theme of ["light", "dark"]) for (const [name, run] of cases) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: theme, reducedMotion: "reduce" });
    await context.addInitScript(() => {
      const read = Storage.prototype.getItem, write = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
      Storage.prototype.getItem = function(key) { if (key.startsWith("noah.pending.") && window.fixture?.failRecoveryRead) throw new Error("Synthetic storage read unavailable"); return read.call(this, key); };
      Storage.prototype.setItem = function(key, value) { if (key.startsWith("noah.pending.") && window.fixture?.failRecoveryWrite) throw new Error("Synthetic storage write unavailable"); return write.call(this, key, value); };
      Storage.prototype.removeItem = function(key) { if (key.startsWith("noah.pending.") && window.fixture?.failRecoveryClear) throw new Error("Synthetic storage clear unavailable"); return remove.call(this, key); };
    });
    const page = await context.newPage(); page.setDefaultTimeout(6000); const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let passed = false; let error;
    try {
      await page.goto(base); await page.getByRole("textbox", { name: "Message Noah", exact: true }).waitFor();
      await page.waitForTimeout(30); await run(page); assert.deepEqual(errors, []);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      assert.equal(overflow, false, "Horizontal overflow at 390px");
      if (name.startsWith("long")) await page.screenshot({ path: resolve(output, `${theme}-${name.split(" ")[0]}.png`) });
      passed = true; console.log(`PASS ${theme} ${name}`);
    } catch (e) { error = e.message; console.log(`FAIL ${theme} ${name}: ${error.split("\n")[0]}`); await page.screenshot({path: resolve(output, `failure-${theme}.png`)}); }
    results.push({ theme, name, passed, ...(error ? { error } : {}) }); await context.close();
  }
} finally { await browser.close(); server.close(); }
await writeFile(resolve(output, "results.json"), JSON.stringify({ scope: "actual native components in RN-web; actual shared server research/task-state DTO generators; real browser platform recovery storage; synthetic auth, HTTP, router and icon adapters; native SecureStore/device/process persistence unverified; no handset/provider validation", toolchain: { node: process.version, expo: require("expo/package.json").version, reactNative: require("react-native/package.json").version, react: require("react/package.json").version }, sourceHashes, requestErrorContracts: { typed409: "passed", untyped409: "passed", transport: "real loopback HTTP; actual request.ts parser; synthetic auth" }, results }, null, 2));
console.log(`${results.filter(x => x.passed).length}/${results.length} passed`);
process.exitCode = results.some(x => !x.passed) ? 1 : 0;
