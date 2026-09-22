/**
 * Open the main web surfaces at every breakpoint and report the ones that do
 * not render.
 *
 * The directive asks for the application to be inspected at desktop, tablet,
 * narrow mobile and large mobile, and for before-screenshots of the main
 * surfaces. Doing that by hand once produces a folder nobody can reproduce;
 * doing it here produces a folder anyone can regenerate and a non-zero exit
 * code when a surface breaks.
 *
 *   npm run build && PORT=3200 npm run start   # one shell
 *   node scripts/smoke-web.mjs                 # another
 *
 * SMOKE_BASE overrides the origin. SMOKE_LABEL names the screenshot set, so
 * `before` and `after` can be diffed. Exit code is the number of bad renders.
 *
 * This is a render check, not a visual-regression check: it catches a surface
 * that throws, renders nothing, or logs an error. A surface that renders badly
 * still passes, which is what the screenshots are for.
 */
import { chromium } from "playwright-core";
import { existsSync, readdirSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const BASE = process.env.SMOKE_BASE || "http://localhost:3200";
const LABEL = process.env.SMOKE_LABEL || "current";
const OUT = process.env.SMOKE_OUT || `/tmp/nowww-shots/${LABEL}`;

/** Playwright's browser directory carries a build number and a layout that
 *  both change between versions, so the binary is found by name. */
function findChromium() {
  if (process.env.SMOKE_CHROMIUM) return process.env.SMOKE_CHROMIUM;
  const home = process.env.HOME || homedir();
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, "/opt/pw-browsers",
    join(home, ".cache", "ms-playwright"), join(home, "Library", "Caches", "ms-playwright")]
    .filter((r) => r && existsSync(r));
  const NAMES = ["chrome", "headless_shell", "chrome-headless-shell"];
  const build = (n) => Number(n.split("-").pop()) || 0;
  const entries = roots.flatMap((root) => readdirSync(root).map((name) => ({ root, name })))
    .sort((a, b) => build(b.name) - build(a.name));
  for (const prefix of ["chromium-", "chromium_headless_shell-"]) {
    for (const { root, name } of entries) {
      if (!name.startsWith(prefix)) continue;
      let children;
      try { children = readdirSync(join(root, name), { withFileTypes: true }); } catch { continue; }
      for (const child of children) {
        if (!child.isDirectory()) continue;
        for (const bin of NAMES) {
          const p = join(root, name, child.name, bin);
          if (existsSync(p)) return p;
        }
      }
    }
  }
}

/**
 * The surfaces a person actually reaches, not every route.
 *
 * `auth` marks the ones whose data needs a session. Signed out, their fetches
 * answer 401 and the page shows its sign-in state, which is the boundary
 * working rather than a defect. Counting those as failures gave 42/80 on a
 * healthy tree, and a check that cries wolf is one people learn to ignore --
 * so the 401 is expected there and still a failure anywhere else.
 */
const SURFACES = [
  { path: "/" }, { path: "/explore" }, { path: "/feed" }, { path: "/ride" },
  { path: "/delivery" }, { path: "/orders" }, { path: "/agent" }, { path: "/join" },
  // `focused` marks a flow that deliberately omits the site navigation: a
  // signup should not offer six ways out mid-step. They still need a <main>
  // and a working skip link, so only the nav assertion is lifted.
  { path: "/onboard/customer", auth: true, focused: true },
  { path: "/onboard/merchant", auth: true, focused: true },
  { path: "/onboard/driver", auth: true, focused: true },
  { path: "/merchant", auth: true, focused: true },
  { path: "/driver", auth: true, focused: true },
  { path: "/customer", auth: true, focused: true },
  { path: "/support", auth: true }, { path: "/rewards", auth: true },
  { path: "/profile", auth: true }, { path: "/offers" },
  { path: "/auth/sign-in" }, { path: "/licensed" },
];

/** §2 asks for these four. Widths are real devices, not round numbers. */
const BREAKPOINTS = [
  { name: "mobile-narrow", width: 360, height: 780 },
  { name: "mobile-large", width: 430, height: 932 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "desktop", width: 1440, height: 900 },
];

/** Certificate and proxy failures are the sandbox, not the application, and a
 *  surface showing its network error state has behaved correctly. */
const ENVIRONMENTAL = /ERR_CERT_|ERR_PROXY_|ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED/;

const executablePath = findChromium();
if (!executablePath) { console.error("No Chromium found. Set SMOKE_CHROMIUM."); process.exit(1); }
console.log(`Chromium: ${executablePath}\nBase: ${BASE}\nScreenshots: ${OUT}\n`);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
let bad = 0;

for (const bp of BREAKPOINTS) {
  console.log(`--- ${bp.name} (${bp.width}x${bp.height}) ---`);
  for (const surface of SURFACES) {
    const route = surface.path;
    // A fresh context per surface, so one page's stored state cannot decide
    // whether the next one passes.
    const ctx = await browser.newContext({
      viewport: { width: bp.width, height: bp.height },
      deviceScaleFactor: 1,
      colorScheme: "light",
    });
    const page = await ctx.newPage();
    const errors = [];
    let ignored = 0;
    // A 401 on a surface that needs a session is the boundary answering, not
    // a fault. Anywhere else it is a fault, so the allowance is per surface.
    const expected = (t) => ENVIRONMENTAL.test(t) || (surface.auth && /\b401\b/.test(t));
    const note = (t) => (expected(t) ? ignored++ : errors.push(t));
    page.on("pageerror", (e) => note(`pageerror: ${e.message.split("\n")[0]}`));
    page.on("console", (m) => { if (m.type() === "error") note(`console: ${m.text().split("\n")[0].slice(0, 200)}`); });

    let status = "?", chars = 0;
    try {
      const resp = await page.goto(BASE + route, { waitUntil: "load", timeout: 60000 });
      status = resp ? resp.status() : "no-response";
      await page.waitForTimeout(1800);
      chars = ((await page.locator("body").innerText().catch(() => "")) || "").trim().length;

      /**
       * Landmarks, checked where they can actually be seen.
       *
       * A source-level check cannot do this: several pages delegate the shell
       * to the component they render, so grepping the page file reports a
       * missing shell that is plainly there in the browser. Rendered is the
       * only honest place.
       *
       * /support used AppShell on no branch and /rewards on only one, so a
       * signed-out visitor to either had no header, no bottom bar and nowhere
       * to go, and "Skip to content" pointed at a #main-content that did not
       * exist.
       */
      const landmarks = await page.evaluate(() => {
        const skip = document.querySelector('a[href^="#"]');
        const href = skip?.getAttribute("href") ?? "";
        return {
          main: Boolean(document.querySelector("main")),
          nav: Boolean(document.querySelector("nav")),
          skipTargetExists: href ? Boolean(document.querySelector(href)) : null,
          skipTargetIsMain: href ? document.querySelector(href)?.tagName === "MAIN" : null,
        };
      }).catch(() => null);
      if (landmarks) {
        if (!landmarks.main) errors.push("no <main> landmark");
        if (!landmarks.nav && !surface.focused) errors.push("no <nav> landmark — this page has no navigation");
        if (landmarks.skipTargetExists === false) errors.push('"Skip to content" points at a target that does not exist');
        if (landmarks.skipTargetExists && !landmarks.skipTargetIsMain) errors.push("the skip target is not a <main>");
      }
      const file = join(OUT, `${bp.name}${route.replace(/\//g, "_") || "_root"}.png`);
      await page.screenshot({ path: file });
    } catch (e) {
      errors.push(`navigation: ${e.message.split("\n")[0]}`);
    }

    // Blank counts as failure even with nothing logged: a bad conditional
    // returns null and throws nothing at all.
    const ok = chars > 0 && errors.length === 0 && status !== 500;
    if (!ok) bad++;
    console.log(`  ${ok ? "PASS" : "FAIL"} ${route.padEnd(20)} http=${status} chars=${chars}${ignored ? ` (${ignored} environmental)` : ""}`);
    for (const e of errors.slice(0, 3)) console.log(`       ${e}`);
    await ctx.close();
  }
}

await browser.close();
const total = SURFACES.length * BREAKPOINTS.length;
console.log(`\n${total - bad}/${total} surface renders clean across ${BREAKPOINTS.length} breakpoints`);
console.log(`screenshots in ${OUT}`);
process.exit(bad);
