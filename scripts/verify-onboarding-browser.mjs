import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const requireMobile = createRequire(new URL("../mobile/package.json", import.meta.url));
const { chromium } = requireMobile("playwright-core");
const base = new URL(process.env.SMOKE_BASE_URL || "http://127.0.0.1:3000");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname), "Browser fixtures require a loopback server");
assert.ok(!base.username && !base.password && !base.search && !base.hash && base.pathname === "/");
const output = resolve(root, "coverage/onboarding-browser");
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.SMOKE_CHROMIUM || process.env.CHROMIUM_EXECUTABLE_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const results = [];
const failures = [];
const flows = [
  { role: "customer", nameLabel: "Full name", finish: "Enter nowww", accountRole: "USER" },
  { role: "merchant", nameLabel: "Owner full name", finish: "Open merchant app", accountRole: "VENDOR" },
  { role: "driver", nameLabel: "Full name", finish: "Open General app", accountRole: "DRIVER" },
];

try {
  for (const width of [390, 1280]) {
    for (const flow of flows) {
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 960 } });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      const requests = [];
      let releaseRegistration;
      const registrationRelease = new Promise(resolve => { releaseRegistration = resolve; });
      const duplicate = "An account already uses those contact details";
      const unavailable = "Registration is temporarily unavailable. Try again.";
      // Real components and local production assets; synthetic API failures.
      // No account, document, payment or order is written by this browser run.
      await page.route("**/*", route => {
        if (new URL(route.request().url()).origin !== base.origin) return route.abort();
        return route.continue();
      });
      await page.route("**/api/profile", route => route.fulfill({
        status: 401, contentType: "application/json", body: JSON.stringify({ error: "Sign in required" }),
      }));
      await page.route("**/api/auth/register", async route => {
        requests.push(route.request().postDataJSON());
        if (requests.length === 1) {
          await registrationRelease;
        }
        await route.fulfill({
          status: requests.length === 1 ? 409 : 503,
          contentType: "application/json",
          body: JSON.stringify({ error: requests.length === 1 ? duplicate : unavailable }),
        });
      });
      const next = async () => {
        await page.getByRole("button", { name: "Continue", exact: true }).click();
      };
      try {
        const profileResponse = page.waitForResponse(response => new URL(response.url()).pathname === "/api/profile");
        await page.goto(new URL(`/onboard/${flow.role}`, base).href);
        await profileResponse;
        await next();
        const originalName = `Synthetic ${flow.role} Applicant`;
        await page.getByLabel(flow.nameLabel, { exact: true }).fill(originalName);
        await page.getByLabel("Email", { exact: true }).or(page.getByLabel("Work email", { exact: true })).fill(`${flow.role}@example.test`);
        await page.getByLabel("Phone", { exact: true }).fill("0821234567");
        const password = page.getByLabel("Password", { exact: true });
        if (await password.count()) await password.fill("synthetic-browser-password");
        if (flow.role === "merchant") {
          await page.getByLabel("Business / trading name", { exact: true }).fill("Synthetic Review Store");
          await page.getByLabel("Storefront address", { exact: true }).fill("Synthetic location only");
        }
        await next();
        if (flow.role === "customer") {
          await page.getByRole("combobox").selectOption("Umkomaas");
          await page.getByLabel("Suburb / area", { exact: true }).fill("Synthetic area");
        } else if (flow.role === "driver") {
          await page.getByLabel("Make", { exact: true }).fill("Synthetic make");
          await page.getByLabel("Model", { exact: true }).fill("Synthetic model");
          await page.getByLabel("Number plate", { exact: true }).fill("DEMO 123");
        }
        await next();
        if (flow.role !== "customer") {
          for (const checkbox of await page.getByRole("checkbox").all()) await checkbox.check();
        }
        await next();
        await page.getByRole("heading", { name: "Review and finish", exact: true }).waitFor();
        const back = page.getByRole("button", { name: "Back", exact: true });
        assert.equal(await back.count(), 1, "Review must allow correction without restarting onboarding");
        await Promise.all([
          page.waitForRequest(request => new URL(request.url()).pathname === "/api/auth/register" && request.method() === "POST", { timeout: 10_000 }),
          page.getByRole("button", { name: flow.finish, exact: true }).click(),
        ]);
        assert.equal(await back.isDisabled(), true, "Back must wait for an in-flight submission");
        assert.equal(await page.getByRole("button", { name: flow.finish, exact: true }).isDisabled(), true);
        releaseRegistration();
        await page.getByRole("alert").filter({ hasText: duplicate }).waitFor();
        await back.click();
        assert.equal(await page.getByText(duplicate, { exact: true }).count(), 0, "Back must clear the previous submission error");
        await back.click();
        await back.click();
        assert.equal(await page.getByLabel(flow.nameLabel, { exact: true }).inputValue(), originalName);
        assert.equal(await page.getByLabel("Phone", { exact: true }).inputValue(), "0821234567");
        const revisedName = `Revised ${flow.role} Applicant`;
        await page.getByLabel(flow.nameLabel, { exact: true }).fill(revisedName);
        await page.getByLabel("Phone", { exact: true }).fill("0831234567");
        await next();
        if (flow.role === "driver") assert.equal(await page.getByLabel("Make", { exact: true }).inputValue(), "Synthetic make");
        if (flow.role === "customer") assert.equal(await page.getByLabel("Suburb / area", { exact: true }).inputValue(), "Synthetic area");
        await next();
        if (flow.role !== "customer") {
          for (const checkbox of await page.getByRole("checkbox").all()) assert.equal(await checkbox.isChecked(), true);
        }
        await next();
        await page.getByRole("button", { name: flow.finish, exact: true }).click();
        await page.getByRole("alert").filter({ hasText: unavailable }).waitFor();
        assert.equal(requests.length, 2);
        assert.equal(requests[1].name, revisedName);
        assert.equal(requests[1].phone, "+27831234567");
        assert.equal(requests[1].role, flow.accountRole);
        assert.equal(await back.isEnabled(), true);
        assert.deepEqual(errors, [], "Unexpected runtime error");
        const screenshot = `${flow.role}-${width}.png`;
        await page.screenshot({ path: resolve(output, screenshot) });
        results.push({ role: flow.role, width, passed: true, screenshot, registrationRequests: requests.length });
        console.log(`PASS ${flow.role} ${width}: review, correction, pending guard, failure and retry`);
      } catch (error) {
        releaseRegistration();
        const message = error instanceof Error ? error.message : String(error);
        failures.push({ role: flow.role, width, error: message });
        console.error(`FAIL ${flow.role} ${width}: ${message}`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
writeFileSync(resolve(output, "report.json"), JSON.stringify({
  synthetic: true,
  scope: "Actual onboarding components; registration/profile APIs intercepted; no real accounts or payment",
  results, failures,
}, null, 2));
console.log(`${results.length} onboarding journeys passed; ${failures.length} failed`);
process.exitCode = failures.length || results.length !== 6 ? 1 : 0;
