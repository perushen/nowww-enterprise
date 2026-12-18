import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import pg from "pg";

const { chromium } = createRequire(new URL("../mobile/package.json", import.meta.url))("playwright-core");
const url = process.env.DATABASE_URL;
const base = "http://127.0.0.1:3458";
assert.match(url, /^postgresql:\/\/pilot@127\.0\.0\.1:56589\/nowww_freshstop_\d+$/);
assert.equal(process.env.NEXT_PUBLIC_APP_URL, base);
const db = new pg.Client({ connectionString: url });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const product = ["fixture-freshstop-pack"];
const folder = "coverage/freshstop-browser";
try {
  await db.connect();
  await mkdir(folder, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, timezoneId: "America/New_York" });
  page.setDefaultTimeout(60000);
  const button = name => page.getByRole("button", { name });
  const screenshot = async name => {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: folder + "/" + name + ".png", fullPage: true, animations: "disabled", style: "nextjs-portal { display: none }" });
  };
  let confirmations = 0;
  await page.route("**/*", async route => {
    const req = route.request();
    if (new URL(req.url()).origin !== base) return route.abort();
    if (req.url().endsWith("/api/pilot/freshstop") && req.method() === "POST" && req.postDataJSON().confirmed) {
      confirmations++;
      if (confirmations === 3) {
        const reply = await route.fetch();
        assert.equal(reply.status(), 200);
        return route.abort("connectionfailed"); // The server committed. The browser got no answer.
      }
    }
    return route.continue();
  });
  await page.addInitScript(() => localStorage.setItem("nowww-session-v2", JSON.stringify({
    state: { userId: "fixture-buyer", role: "USER", onboarded: true }, version: 0,
  })));
  await db.query('UPDATE "PilotStock" SET paused=false, units=2 WHERE "productId"=$1', product);
  await page.goto(base + "/pilot/freshstop", { timeout: 90000 });
  await button("Review one pack").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await screenshot("pack");
  // A normal checkout reaches the same Orders reference. Cancel it before
  // preparation so this disposable pack is available for the lost-reply test.
  await button("Review one pack").click();
  await page.getByRole("checkbox").check();
  await button("Confirm test delivery").click();
  await page.getByText("Order received").waitFor();
  const active = await db.query('SELECT id FROM "Booking" WHERE status=\'PENDING\'');
  assert.equal(active.rowCount, 1);
  const bookingId = active.rows[0].id;
  await page.getByText("Ref " + bookingId.slice(0, 10)).waitFor();
  const cancelled = await page.request.post(base + "/api/bookings/" + bookingId + "/cancel", {
    headers: { "x-nowww-user-id": "fixture-buyer" }, data: {},
  });
  assert.equal(cancelled.status(), 200);
  await page.setViewportSize({ width: 320, height: 680 });
  await page.reload();
  await button("Review one pack").waitFor();
  await screenshot("small");
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Review one pack").click();
  await page.getByText(/SAST/).waitFor();
  assert(await button("Confirm test delivery").isDisabled());
  await page.getByRole("checkbox").check();
  await screenshot("review");
  await db.query('UPDATE "Product" SET price=71 WHERE id=$1', product);
  await button("Confirm test delivery").click();
  await page.getByText(/Review the pack again/).waitFor();
  assert.equal((await db.query('SELECT id FROM "Booking"')).rowCount, 3);
  await button("Review one pack").click();
  await page.getByText(/86\.00/).waitFor();
  await page.getByRole("checkbox").check();
  await button("Confirm test delivery").click();
  await page.getByText(/lost the reply/).waitFor();
  await db.query('UPDATE "PilotStock" SET paused=true WHERE "productId"=$1', product);
  await page.reload();
  await page.getByText("Order received").waitFor();
  const orders = await db.query('SELECT id FROM "Booking" WHERE "totalCents"=8600');
  assert.equal(orders.rowCount, 1);
  const id = orders.rows[0].id;
  const ref = "Ref " + id.slice(0, 10);
  await page.getByText(ref).waitFor();
  assert.equal(confirmations, 3);
  await page.emulateMedia({ colorScheme: "dark" });
  await screenshot("recovered");
  await page.getByRole("link", { name: "Continue to orders" }).click();
  await page.getByText(ref, { exact: false }).waitFor();
  await button(/Simulate payment/).click();
  await page.getByText("Test payment confirmed.").waitFor();
  assert.equal((await db.query('SELECT units FROM "PilotStock" WHERE "productId"=$1', product)).rows[0].units, 1);
  const result = await db.query('SELECT "paymentProvider","merchantStatus" FROM "Booking" WHERE id=$1', [id]);
  assert.deepEqual(result.rows[0], { paymentProvider: "demo", merchantStatus: "PENDING" });
  console.log("PASS browser …" + id.slice(-6), "confirm, cancel, price refusal, lost reply, paused reload, one debit, Orders demo checkout");
} finally {
  await browser.close();
  await db.end();
}
