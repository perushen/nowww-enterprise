import assert from "node:assert/strict";
import { launchFixtures, fixtureContext, base } from "./browser-fixtures.mjs";
const { browser } = await launchFixtures("noah-keyboard-browser");
try {
  for (const [width, mode] of [[320, "layout"], [390, "visual"], [430, "visual"]]) {
    const { context, page, errors } = await fixtureContext(browser, width, "light");
    try {
      const dock = page.locator(".dock-float");
      const keyboard = page.locator(".app-shell-fit[data-noah-keyboard]");
      await page.goto(new URL("/agent", base).href);
      const input = page.getByLabel("Message Noah", { exact: true });
      await page.getByRole("button", { name: "Help me plan dinner" }).click();
      await page.waitForFunction(() => document.activeElement?.id === "noah-input");
      await input.fill("Keep this local draft");
      assert.ok(await dock.isVisible());
      const available = 330;
      if (mode === "layout") await page.setViewportSize({ width, height: available });
      else await page.evaluate((height) => {
        Object.defineProperty(visualViewport, "height", { configurable: true, value: height });
        visualViewport.dispatchEvent(new Event("resize"));
      }, available);
      await keyboard.waitFor();
      assert.equal(await dock.isVisible(), false);
      const send = await page.getByRole("button", { name: "Send message", exact: true }).boundingBox();
      assert.ok(send && send.y >= 0 && send.height >= 44 && send.y + send.height <= available, JSON.stringify(send));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.equal(await input.inputValue(), "Keep this local draft");
      if (mode === "visual") {
        await page.evaluate(() => {
          Object.defineProperty(visualViewport, "scale", { configurable: true, value: 1.5 });
          visualViewport.dispatchEvent(new Event("resize"));
        });
        await keyboard.waitFor({ state: "detached" });
        assert.ok(await dock.isVisible(), "Pinch zoom is not a keyboard.");
        await page.evaluate(() => { delete visualViewport.scale; delete visualViewport.height; visualViewport.dispatchEvent(new Event("resize")); });
      } else await page.setViewportSize({ width, height: 900 });
      await keyboard.waitFor({ state: "detached" });
      assert.ok(await dock.isVisible());
      assert.equal(await input.inputValue(), "Keep this local draft");
      assert.deepEqual(errors, []);
      console.log(width, mode, "keyboard fit, draft and restored dock PASS");
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
