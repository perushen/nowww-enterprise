/**
 * Open every screen in a browser and report the ones that do not render.
 *
 * This exists because "mobile typecheck clean" was true for months while the
 * app could not start at all: tsc reads types, and the thing that was broken
 * was a package resolution Metro only discovers when it bundles. A screen that
 * throws on mount typechecks perfectly.
 *
 * A browser is not a phone. react-native-web runs the render path -- imports,
 * hooks, component trees, the empty and error states -- and does not run the
 * native modules (secure store, document picker, notifications, maps). So a
 * pass here means "this screen renders"; it does not mean "this screen works
 * on a device". It is the floor, not the ceiling, and the floor was missing.
 *
 *   npx expo start --web --port 8081 --clear   # in one shell
 *   node scripts/smoke-screens.mjs             # in another
 *
 * Restart the bundler with --clear after changing a screen. Metro serves the
 * bundle it already has, and under CI=1 it does not watch for changes, so a
 * run against a stale bundler reports the code you had rather than the code
 * you have. This is not hypothetical: it passed a screen I had deliberately
 * broken, and the harness looked trustworthy while testing nothing.
 *
 * SMOKE_BASE overrides the bundler URL. Exit code is the number of bad
 * screens, so CI can gate on it.
 */
import { chromium } from "playwright-core";
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const BASE = process.env.SMOKE_BASE || "http://localhost:8081";

/**
 * Playwright's bundled Chromium, whose directory carries a build number that
 * changes with every upgrade. Resolved rather than hard-coded, because a
 * hard-coded path turns a routine dependency bump into a broken smoke test
 * that looks like a broken app.
 */
function findChromium() {
  if (process.env.SMOKE_CHROMIUM) return process.env.SMOKE_CHROMIUM;
  /**
   * Every place Playwright actually puts browsers. PLAYWRIGHT_BROWSERS_PATH
   * when a host sets one; this container's shared directory; and the per-user
   * cache, which is where a GitHub runner puts them.
   */
  const home = process.env.HOME || homedir();
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    "/opt/pw-browsers",
    join(home, ".cache", "ms-playwright"),
    join(home, "Library", "Caches", "ms-playwright"),
  ].filter((r) => r && existsSync(r));
  if (!roots.length) return undefined;

  /**
   * The binary is searched for by name rather than at a known path, because
   * the path is not stable. Playwright build 1194 ships chrome-linux/chrome
   * and chrome-linux/headless_shell; build 1243 ships chrome-linux64/chrome
   * and chrome-headless-shell-linux64/chrome-headless-shell. Hardcoding
   * either layout passes on whichever machine happens to have it and fails on
   * the other -- which is exactly what happened: two green local runs against
   * 1194, two red CI runs against 1243, with the same code.
   */
  const NAMES = ["chrome", "headless_shell", "chrome-headless-shell"];
  const build = (name) => Number(name.split("-").pop()) || 0;
  const executable = (path) => {
    try { return statSync(path).isFile(); } catch { return false; }
  };

  /** One level down from a browser directory, which is where all layouts put it. */
  const binaryIn = (dir) => {
    let children;
    try { children = readdirSync(dir, { withFileTypes: true }); } catch { return undefined; }
    for (const child of children) {
      if (!child.isDirectory()) continue;
      for (const name of NAMES) {
        const candidate = join(dir, child.name, name);
        if (executable(candidate)) return candidate;
      }
    }
    return undefined;
  };

  // Newest build first, and full Chromium before the headless shell -- which
  // runs this perfectly well, so it is a fallback rather than a failure.
  const entries = roots
    .flatMap((root) => readdirSync(root).map((name) => ({ root, name })))
    .sort((a, b) => build(b.name) - build(a.name));
  for (const prefix of ["chromium-", "chromium_headless_shell-"]) {
    for (const { root, name } of entries) {
      if (!name.startsWith(prefix)) continue;
      const bin = binaryIn(join(root, name));
      if (bin) return bin;
    }
  }
  return undefined;
}


/** Every route the router exposes. One page each: a screen that cannot render
 *  on its own is a screen that cannot be demonstrated. */
const ROUTES = [
  "/", "/feed", "/ride", "/track", "/orders", "/chat", "/account", "/privacy",
  "/join", "/documents", "/checkout", "/merchant", "/rewards",
  "/support", "/offers", "/driver", "/messages", "/noah", "/notifications",
];

/**
 * Certificate failures are the sandbox's proxy, not the application, and a
 * screen that shows its network error state because a fetch failed has done
 * exactly the right thing. Counting that as a failure would train everyone to
 * ignore this script's output, which is worse than not having it.
 *
 * A refused or tunnelled-away connection is the same case. CI points the app
 * at a closed port on purpose (see .github/workflows/ci.yml), so every screen
 * is rendered in its "cannot reach NOWWW" state: the render path is what this
 * script tests, and a screen that throws when the API is down still fails,
 * because that arrives as a pageerror, not as a failed request. Before this,
 * the app's default API was production, so the feed screen passed or failed
 * on whether nowww.co.za happened to answer -- measured on 22 September, when
 * a sandbox that cannot reach it reported 15/16 for a tree that is 16/16.
 */
const ENVIRONMENTAL = /ERR_CERT_|ERR_PROXY_|ERR_NETWORK_CHANGED|ERR_TUNNEL_CONNECTION_FAILED|ERR_CONNECTION_REFUSED/;

const executablePath = findChromium();
if (!executablePath) {
  console.error("No Chromium found. Set SMOKE_CHROMIUM to its path.");
  process.exit(1);
}

// Printed because "No Chromium found" in CI is otherwise a guess about which
// of four directories was looked in.
console.log(`Chromium: ${executablePath}`);

const browser = await chromium.launch({
  executablePath,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

let bad = 0;
for (const route of ROUTES) {
  // A fresh context per route, so one screen's stored session or crashed
  // state cannot make the next one pass or fail.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  const ignored = [];
  const note = (text) => (ENVIRONMENTAL.test(text) ? ignored : errors).push(text);

  page.on("pageerror", (e) => note(`pageerror: ${e.message.split("\n")[0]}`));
  page.on("console", (m) => {
    if (m.type() === "error") note(`console: ${m.text().split("\n")[0].slice(0, 300)}`);
  });

  let status = "?";
  let chars = 0;
  let sample = "";
  try {
    const resp = await page.goto(BASE + route, { waitUntil: "load", timeout: 120000 });
    status = resp ? resp.status() : "no-response";
    // React mounts after load. Without this, every screen is blank and the
    // script reports a catastrophe that is entirely its own.
    await page.waitForTimeout(4000);
    if (route === "/privacy") {
      await page.getByRole("heading", { name: "Delete account" }).waitFor({ state: "visible", timeout: 5000 });
      await page.getByText("Sign in to request deletion", { exact: true }).waitFor({ state: "visible", timeout: 5000 });
    }
    const text = (await page.locator("#root").innerText().catch(() => "")).trim();
    chars = text.length;
    sample = text.slice(0, 110).replace(/\s+/g, " ");
  } catch (e) {
    errors.push(`navigation: ${e.message.split("\n")[0]}`);
  }

  // Blank is a failure even with no error logged: a screen can return null
  // from a bad conditional and throw nothing at all.
  const ok = chars > 0 && errors.length === 0;
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"} ${route.padEnd(12)} http=${status} chars=${chars}`);
  if (chars === 0) console.log("     RENDERED NOTHING");
  for (const e of errors.slice(0, 4)) console.log(`     ${e}`);
  if (ignored.length) console.log(`     (${ignored.length} environmental, ignored)`);
  if (ok) console.log(`     "${sample}"`);

  await ctx.close();
}

await browser.close();
console.log(`\n${ROUTES.length - bad}/${ROUTES.length} screens rendered clean`);
process.exit(bad);
