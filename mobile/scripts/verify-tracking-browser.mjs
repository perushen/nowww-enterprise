/** Actual native tracking component/API mapping rendered through RN-web.
 * Auth, HTTP, navigation and focus events are controlled; no handset/provider claim. */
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
const output = resolve(mobile, "../coverage/native-tracking-browser");
const adapters = `
import React from "react";
const f = window.fixture;
export class ApiError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
export const router = { push: value => f.navigation.push(value) };
export function useLocalSearchParams() { const [id, setId] = React.useState(f.id); f.changeId = setId; return { id }; }
export function useFocusEffect(callback) {
 React.useEffect(() => { let cleanup; f.focus = () => { cleanup = callback(); }; f.blur = () => { cleanup?.(); }; f.focus(); return () => f.blur(); }, [callback]);
}
export async function currentSession() { return f.account ? { user: { id: f.account } } : null; }
export async function accessToken() { return f.account ? "synthetic-" + f.account : null; }
export const supabase = { auth: { onAuthStateChange(callback) { f.listeners.push(callback); return { data: { subscription: { unsubscribe() { f.listeners = f.listeners.filter(x => x !== callback); } } } }; } } };
export async function request(path, init = {}) {
 const actor = f.account;
 if (path.startsWith("/api/bookings/") && !path.endsWith("/otp") && !path.endsWith("/cancel")) {
   const recorded = { path, actor, aborted: false }; f.reads.push(recorded);
   init.signal?.addEventListener("abort", () => { recorded.aborted = true; });
   const status = f.readStatus;
   const booking = { ...structuredClone(f.booking), id: path.split("/").at(-1), pickup: { address: "Private pickup for " + actor }, otpCode: actor === "rider-a" ? "123456" : "654321" };
   if (f.holdRead) await new Promise(resolve => { f.releaseRead = resolve; });
   if (status !== undefined && status !== null) throw new ApiError(status, "Synthetic tracking read failed");
   return { booking };
 }
 const recorded = { path, actor, aborted: false }; f.actions.push(recorded);
 init.signal?.addEventListener("abort", () => { recorded.aborted = true; });
 if (f.holdAction) await new Promise(resolve => { f.releaseAction = resolve; });
 if (path.endsWith("/otp")) return { ok: true, otpCode: "999999" };
 if (path.endsWith("/cancel")) return { booking: { id: f.id, status: "CANCELLED" }, message: "Synthetic old cancellation notice" };
 if (path === "/api/chat") return { conversation: { id: "private-chat-" + actor } };
 if (path === "/api/agent/collected") return { ok: true };
 throw new Error("Unexpected controlled tracking request " + path);
}
export async function publicFetch() { throw new Error("Unexpected public tracking request"); }
export default { expoConfig: { extra: { apiUrl: "http://127.0.0.1:59999" } } };
`;
const entry = `import React from "react"; import { createRoot } from "react-dom/client"; import TrackScreen from ${JSON.stringify(resolve(mobile, "app/track.tsx"))}; const root=createRoot(document.getElementById("root")); root.render(React.createElement(TrackScreen));`;
const result = await build({ stdin: { contents: entry, resolveDir: mobile, loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
 alias: { "react-native": dirname(require.resolve("react-native-web/package.json")), react: dirname(require.resolve("react/package.json")), "react-dom": dirname(require.resolve("react-dom/package.json")) },
 define: { "process.env.NODE_ENV": '"test"', "process.env.EXPO_PUBLIC_API_URL": '"http://127.0.0.1:59999"', __DEV__: "false" },
 plugins: [{ name: "controlled-tracking-boundaries", setup(b) {
   b.onResolve({ filter: /^(expo-router|expo-constants)$|^(?:\.\.\/src|\.)\/(session|request)$/ }, args => ({ path: /\/request$/.test(args.path) ? "request" : args.path, namespace: "fixture" }));
   b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: adapters, resolveDir: mobile, loader: "js" }));
 } }],
});
const initial = `window.fixture = { id: "trip_fixture", account: "rider-a", reads: [], actions: [], navigation: [], listeners: [], booking: { type: "RIDE", status: "ASSIGNED", total: 123.45, paymentStatus: "PAID", fulfillment: "delivery", createdAt: "2026-10-25T07:00:00.000Z", dropoff: { address: "Synthetic destination" }, driver: { vehicle: "Synthetic vehicle", user: { name: "Synthetic General" } } }, ...window.trackingSetup };`;
const fontNames = ["400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold"];
const fonts = Object.fromEntries(await Promise.all(fontNames.map(async name => [name, await readFile(resolve(mobile, `node_modules/@expo-google-fonts/outfit/${name}/Outfit_${name}.ttf`))])));
const css = fontNames.map(name => `@font-face{font-family:"Outfit_${name}";src:url("/fonts/${name}")}`).join("");
const server = createServer((req, res) => {
 if (req.url === "/screen.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(result.outputFiles[0].text); return; }
 if (req.url?.startsWith("/fonts/")) { res.writeHead(200, { "Content-Type": "font/ttf" }); res.end(fonts[req.url.split("/").at(-1)]); return; }
 res.writeHead(200, { "Content-Type": "text/html" });res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><p>Synthetic tracking regression — no real trips or payments</p><div id="root"></div><script>${initial}</script><script src="/screen.js"></script></body></html>`);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.SMOKE_CHROMIUM, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const results = [];
const sourcePaths = ["mobile/app/track.tsx", "mobile/src/api.ts", "mobile/src/chat-api.ts", "mobile/src/request-signal.ts", "lib/payment-refund-copy.ts", "mobile/scripts/verify-tracking-browser.mjs"];
const sourceHashes = Object.fromEntries(await Promise.all(sourcePaths.map(async path => [path, createHash("sha256").update(await readFile(resolve(mobile, "..", path))).digest("hex")])));
await mkdir(output, { recursive: true });
async function account(page, next) { await page.evaluate(next => { window.fixture.account=next; for(const callback of window.fixture.listeners) callback(next ? "SIGNED_IN" : "SIGNED_OUT", next ? { user:{id:next} } : null); }, next); }
async function privateA(page) { return page.getByText("From Private pickup for rider-a", { exact: true }).count(); }
async function loaded(page) { await page.getByText("From Private pickup for rider-a", { exact: true }).waitFor(); }
const cases = [
 ["repro: retired owner's delayed read cannot reveal pickup or handover code", async page => {
  await page.waitForFunction(() => Boolean(window.fixture.releaseRead));
  await page.evaluate(() => { window.fixture.releaseOriginalRead=window.fixture.releaseRead; });
  await account(page, "rider-b");
  await page.evaluate(() => window.fixture.releaseOriginalRead());
  await page.waitForTimeout(100);
  assert.equal(await privateA(page), 0);
  assert.equal(await page.getByLabel("Handover code 1 2 3 4 5 6").count(), 0);
 }, { holdRead: true }],
 ["account switch immediately clears an already loaded private snapshot", async page => {
  await loaded(page);
  await page.evaluate(() => { window.fixture.holdRead=true; });
  await account(page, "rider-b");
  await page.waitForTimeout(60);
  assert.equal(await privateA(page), 0);
  assert.equal(await page.getByLabel("Handover code 1 2 3 4 5 6").count(), 0);
 }],
 ["blur aborts a held read and refocus cannot adopt its stale response", async page => {
  await page.waitForFunction(() => Boolean(window.fixture.releaseRead));
  await page.evaluate(() => { window.fixture.releaseOldRead=window.fixture.releaseRead; window.fixture.blur(); });
  await page.evaluate(() => window.fixture.releaseOldRead());
  await page.waitForTimeout(60);
  assert.equal(await privateA(page), 0);
  assert.equal(await page.evaluate(() => window.fixture.reads[0].aborted), true);
  await page.evaluate(() => { window.fixture.holdRead=false; window.fixture.focus(); });
  await loaded(page);
 }, { holdRead: true }],
 ["changing booking reference retires the older read", async page => {
  await page.waitForFunction(() => Boolean(window.fixture.releaseRead));
  await page.evaluate(() => { window.fixture.releaseOldRead=window.fixture.releaseRead; window.fixture.holdRead=false; window.fixture.changeId("trip_second"); });
  await loaded(page);
  await page.evaluate(() => window.fixture.releaseOldRead());
  await page.waitForTimeout(60);
  assert.equal(await page.evaluate(() => window.fixture.reads[0].aborted), true);
  assert.equal(await page.getByText(/Ref trip_fixtu/).count(), 0);
 }, { holdRead: true }],
 ["late chat response cannot navigate the replacement account", async page => {
  await loaded(page); await page.evaluate(() => { window.fixture.holdAction=true; });
  await page.getByRole("button", { name: "Message General", exact: true }).click();
  await page.waitForFunction(() => Boolean(window.fixture.releaseAction));
  await account(page, "rider-b");
  await page.evaluate(() => window.fixture.releaseAction());
  await page.waitForTimeout(60);
  assert.deepEqual(await page.evaluate(() => window.fixture.navigation), []);
  assert.equal(await page.evaluate(() => window.fixture.actions[0].aborted), true);
 }],
 ["late renewed code cannot overwrite the replacement account's code", async page => {
  await loaded(page); await page.evaluate(() => { window.fixture.holdAction=true; });
  await page.getByRole("button", { name: "New code", exact: true }).click();
  await page.waitForFunction(() => Boolean(window.fixture.releaseAction));
  await account(page, "rider-b");
  await page.evaluate(() => window.fixture.releaseAction());
  await page.waitForTimeout(60);
  assert.equal(await page.getByLabel("Handover code 9 9 9 9 9 9").count(), 0);
  assert.equal(await page.evaluate(() => window.fixture.actions[0].aborted), true);
 }],
 ["late cancellation cannot show the former account's result or notice", async page => {
  await loaded(page); await page.evaluate(() => { window.fixture.holdAction=true; });
  await page.getByRole("button", { name: "Cancel order", exact: true }).click();
  await page.getByRole("button", { name: "Yes, cancel", exact: true }).click();
  await page.waitForFunction(() => Boolean(window.fixture.releaseAction));
  await account(page, "rider-b");
  await page.evaluate(() => window.fixture.releaseAction());
  await page.waitForTimeout(60);
  assert.equal(await page.getByText("Synthetic old cancellation notice", { exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => window.fixture.actions[0].aborted), true);
 }],
 ["revoked session clears private snapshot and offers sign-in", async page => {
  await loaded(page);
  await account(page, null);
  await page.getByRole("link", { name: "Sign in", exact: true }).waitFor();
  assert.equal(await privateA(page), 0);
  assert.equal(await page.getByLabel("Handover code 1 2 3 4 5 6").count(), 0);
 }],
 ["polling retains stale data only for its current owner and 401 clears it", async page => {
  await loaded(page);
  await page.evaluate(() => { window.fixture.readStatus=0; });
  await page.clock.runFor(5001);
  await page.getByRole("alert").filter({hasText:"Showing what we last knew"}).waitFor();
  assert.equal(await privateA(page), 1);
  await page.evaluate(() => { window.fixture.readStatus=401; });
  await page.clock.runFor(5001);
  await page.getByRole("link", {name:"Sign in",exact:true}).waitFor();
  assert.equal(await privateA(page), 0);
  assert.equal(await page.getByLabel("Handover code 1 2 3 4 5 6").count(), 0);
 }],
 ["collection exposes customer handover code without a false self-complete action", async page => {
  await page.getByText("Your order is ready to collect.", {exact:true}).waitFor();
  await page.getByLabel("Handover code 1 2 3 4 5 6").waitFor();
  assert.equal(await page.getByRole("button", {name:"I have collected my order",exact:true}).count(), 0);
  await page.getByText(/the store must verify it before this order completes/).waitFor();
  assert.equal(await page.evaluate(() => window.fixture.actions.length), 0);
 }, {booking:{type:"GROCERY",status:"ARRIVED",total:50,paymentStatus:"PAID",fulfillment:"collection",vendorId:"fixture-shop",vendor:{businessName:"Fixture store"},createdAt:"2026-10-25T07:00:00.000Z"}}],
 ["same-owner token refresh does not clear or replay an active operation", async page => {
  await loaded(page); await page.evaluate(() => { window.fixture.holdAction=true; });
  await page.getByRole("button", { name: "New code", exact: true }).click();
  await page.waitForFunction(() => Boolean(window.fixture.releaseAction));
  await page.evaluate(() => { for(const callback of window.fixture.listeners) callback("TOKEN_REFRESHED", { user: { id: window.fixture.account } }); window.fixture.releaseAction(); });
  await page.getByLabel("Handover code 9 9 9 9 9 9").waitFor();
  assert.equal(await page.evaluate(() => window.fixture.actions.length), 1);
  assert.equal(await page.evaluate(() => window.fixture.actions[0].aborted), false);
 }],
 ...["PAID", "REFUNDED"].map(paymentStatus => ["cancelled x402 " + paymentStatus + " shows test-token review without a bank-refund claim", async page => {
  await page.getByText("Test crypto payment — no real money", {exact:true}).waitFor();
  const body = await page.locator("#root").innerText();
  assert.match(body, /review/i);
  assert.doesNotMatch(body, /Refund sent to your bank|Your bank decides|refund to your card|We're arranging your refund/);
  assert.match(body, /[Nn]o .*transfer.*confirm|[Nn]o .*transfer.*sent/);
  assert.equal(await page.evaluate(() => window.fixture.actions.length), 0);
 }, {booking:{type:"RIDE",status:"CANCELLED",paymentStatus,paymentProvider:"x402",total:100,fulfillment:"delivery",createdAt:"2026-10-25T07:00:00.000Z"}}]),
 ["x402 cancellation review explains operator review without promising a card refund", async page => {
  await loaded(page);
  await page.getByText("Test crypto payment — no real money", {exact:true}).waitFor();
  await page.getByRole("button", {name:"Cancel order",exact:true}).click();
  const body = await page.locator("#root").innerText();
  assert.match(body, /review/i);
  assert.doesNotMatch(body, /refund to your card|Your bank decides|Refund sent to your bank/);
  assert.match(body, /[Nn]o .*transfer.*confirm|[Nn]o .*transfer.*sent/);
  assert.equal(await page.evaluate(() => window.fixture.actions.length), 0);
 }, {booking:{type:"RIDE",status:"ASSIGNED",paymentStatus:"PAID",paymentProvider:"x402",total:100,fulfillment:"delivery",driver:{vehicle:"Synthetic vehicle",user:{name:"Synthetic General"}},createdAt:"2026-10-25T07:00:00.000Z"}}],
 ["x402 delayed merchant copy does not promise an automatic refund", async page => {
  await loaded(page);
  await page.getByText("Test crypto payment — no real money", {exact:true}).waitFor();
  await page.getByText(/Test-token returns require operator review; no return transfer is confirmed/).waitFor();
  assert.doesNotMatch(await page.locator("#root").innerText(), /You can cancel for a refund while it hasn’t started/);
  assert.equal(await page.evaluate(() => window.fixture.actions.length), 0);
 }, {booking:{type:"GROCERY",status:"PENDING",paymentStatus:"PAID",paymentProvider:"x402",total:100,fulfillment:"delivery",vendorId:"fixture-shop",merchantStatus:"PENDING",merchantOverdue:true,createdAt:"2026-10-25T07:00:00.000Z"}}],

];
try {
 for (const scheme of ["light", "dark"]) for (const [name, run, setup] of cases) {
  if(process.env.NATIVE_TRACKING_REPRO_ONLY === "1" && !name.startsWith("repro:")) continue;
  const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:scheme});const page=await context.newPage();page.setDefaultTimeout(3500);const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await page.addInitScript(setup=>{window.trackingSetup=setup;},setup||{});
  try { await page.clock.install();await page.goto(base);await run(page);assert.deepEqual(errors,[]);results.push({name,scheme,passed:true});console.log(`PASS ${scheme}: ${name}`); }
  catch(e){results.push({name,scheme,passed:false,error:e.message.split("\n")[0]});console.error(`FAIL ${scheme}: ${name}: ${e.message.split("\n")[0]}`);}
  await page.screenshot({path:resolve(output,`${scheme}-${results.length}.png`),fullPage:true});await context.close();
 }
} finally { await browser.close();await new Promise(resolve=>server.close(resolve));await writeFile(resolve(output,"report.json"),JSON.stringify({sourceHashes,synthetic:true,handsetOrProvidersVerified:false,cases:results},null,2)); }
if(results.some(x=>!x.passed)||results.length===0)process.exitCode=1;
