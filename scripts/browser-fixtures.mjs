import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const { chromium } = createRequire(new URL("../mobile/package.json", import.meta.url))("playwright-core");
export const base = new URL(process.env.SMOKE_BASE_URL || "http://127.0.0.1:3000");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname), "Synthetic browser fixtures require a loopback server");
assert.ok(!base.username && !base.password && !base.search && !base.hash && base.pathname === "/");

export async function launchFixtures(name) {
  const output = resolve(root, "coverage", name);
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.SMOKE_CHROMIUM || process.env.CHROMIUM_EXECUTABLE_PATH,
    headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  return { browser, output, report: (results, expected) => writeFileSync(resolve(output, "report.json"), JSON.stringify({ synthetic: true, liveProvidersVerified: false, expectedChecks: expected, complete: results.length === expected, results }, null, 2)) };
}

export async function fixtureContext(browser, width, theme, role = "") {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
  context.setDefaultTimeout(10_000);
  context.setDefaultNavigationTimeout(15_000);
  await context.addInitScript(({ theme, role }) => {
    // App fixtures belong to the top document; provider attribution frames
    // deliberately have an opaque sandbox origin and cannot access storage.
    if (window !== window.top) return;
    if (!localStorage.getItem("nowww-theme")) localStorage.setItem("nowww-theme", theme);
    if (role) localStorage.setItem("nowww-session-v2", JSON.stringify({ state: {
      userId: "synthetic-browser-" + role.toLowerCase(), name: "Synthetic pilot participant", email: "pilot@example.test", role, onboarded: true, cart: [],
    }, version: 0 }));
  }, { theme, role });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  // Fixtures never contact real providers or write to the local database.
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== base.origin) return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Unconfigured synthetic browser endpoint" }) });
    return route.continue();
  });
  await page.route("**/api/profile", route => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Synthetic session only" }) }));
  await page.route("**/api/notifications?*", route => json(route, { notifications: [] }));
  await page.route("**/api/notifications/unread*", route => json(route, { count: 0 }));
  return { context, page, errors };
}
export const json = (route, data, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });

export async function screenshot(page, path) {
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo({ top: 0, behavior: "instant" }); });
  await page.screenshot({ path, fullPage: true });
}

export async function checkThemeLayout(page, theme) {
  await page.waitForFunction(t => document.documentElement.dataset.theme === t, theme);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "Page must not overflow horizontally");
  const samples = await page.locator("h1, h2, .sf-price, .sf-detail, .sf-product-aisle, .sf-image-note, .sf-image-pending > span, .sf-illustration, .sf-hot, #main-content p, #main-content label, h2 + ul li span").evaluateAll(elements => {
    // Let the browser resolve modern CSS colour spaces and composite every
    // translucent ancestor. Treating a 10% amber panel as opaque tests a colour
    // that nobody sees and can miss real contrast failures.
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    function luminance(channels) { return channels.map(c => c / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((s, c, i) => s + c * [.2126, .7152, .0722][i], 0); }
    return elements.filter(e => e.getBoundingClientRect().width && e.textContent.trim()).map(e => {
      const style = getComputedStyle(e);
      let parent = e;
      const layers = [];
      while (parent) {
        layers.push(getComputedStyle(parent).backgroundColor);
        parent = parent.parentElement;
      }
      context.fillStyle = "white"; context.fillRect(0, 0, 1, 1);
      for (const background of layers.reverse()) { context.fillStyle = background; context.fillRect(0, 0, 1, 1); }
      const b = luminance([...context.getImageData(0, 0, 1, 1).data].slice(0, 3));
      context.fillStyle = style.color; context.fillRect(0, 0, 1, 1);
      const a = luminance([...context.getImageData(0, 0, 1, 1).data].slice(0, 3));
      const threshold = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && parseInt(style.fontWeight) >= 700) ? 3 : 4.5;
      return { text: e.textContent.slice(0, 70), ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), threshold };
    });
  });
  for (const sample of samples) assert.ok(sample.ratio >= sample.threshold, `Text contrast ${sample.ratio.toFixed(2)}: ${sample.text}`);
}
