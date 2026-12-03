import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { base, launchFixtures, fixtureContext, json, checkThemeLayout } from "./browser-fixtures.mjs";

// These fixtures exercise actual browser UI against controlled HTTP responses.
// They are not evidence of a real push provider, identity provider or handset.
const fixtures = await launchFixtures("chat-recovery-browser");
const results = [];
const sourceHashes = Object.fromEntries(["components/chat/chat-thread.tsx", "app/api/chat/[id]/route.ts", "lib/chat.ts", "lib/chat-access.ts", "lib/chat-lifecycle.ts", "scripts/verify-chat-recovery-browser.mjs"].map(path => [path, createHash("sha256").update(readFileSync(new URL("../" + path, import.meta.url))).digest("hex")]));
const message = (id, body, mine = false) => ({ id, body, mine, senderType: mine ? "CUSTOMER" : "DRIVER", kind: "TEXT", createdAt: `2026-10-17T08:00:${id === "m1" ? "01" : "02"}.000Z`, redacted: false });
const initial = () => ({
  conversation: { id: "synthetic-chat", bookingId: "synthetic-booking", kind: "CUSTOMER_DRIVER", status: "OPEN", closesAt: null, canPost: true, flagged: false },
  me: { actorType: "CUSTOMER", displayName: "Synthetic customer", muted: false, historyFrom: "2026-10-17T08:00:00.000Z" },
  counterpart: { displayName: "Synthetic General", actorType: "DRIVER", presence: "recent", typing: false },
  booking: { id: "synthetic-booking", type: "RIDE", status: "ASSIGNED", fulfillment: "delivery" },
  messages: [message("m1", "Synthetic first message")], hasMore: false, nextBefore: null,
  canned: [{ id: "thanks", body: "Thank you!" }], attachmentsEnabled: false,
  policy: "Phone numbers and links are removed. Keep this booking on NOWWW.",
});
const refresh = page => page.evaluate(() => window.dispatchEvent(new Event("online")));

try {
  for (const width of [390, 1280]) for (const theme of ["light", "dark"]) {
    const { context, page, errors } = await fixtureContext(fixtures.browser, width, theme, "USER");
    let thread = initial();
    const sends = [];
    let rejectOnce = true;
    let holdNext = false;
    let release;
    try {
      await page.route("**/api/chat/synthetic-chat*", async route => {
        const request = route.request();
        if (request.method() === "PATCH") return json(route, { ok: true });
        if (request.method() === "POST") {
          const input = request.postDataJSON(); sends.push(input);
          if (rejectOnce) { rejectOnce = false; return route.abort("connectionfailed"); }
          if (holdNext) { holdNext = false; await new Promise(resolve => { release = resolve; }); }
          return json(route, { message: message("sent", input.body || "Thank you!", true) }, 201);
        }
        return json(route, thread);
      });
      await page.goto(new URL("/chat/synthetic-chat", base).href);
      await page.getByText("Synthetic first message", { exact: true }).waitFor();
      const draft = page.getByLabel("Message", { exact: true });
      await draft.fill("Please meet at the synthetic landmark");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "Could not reach NOWWW, so we cannot tell whether" }).waitFor();
      await page.waitForFunction(() => !document.querySelector('button[aria-label="Send"]').disabled);
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await page.waitForFunction(() => document.querySelector("#chat-draft").value === "");
      assert.equal(sends.length, 2);
      assert.equal(sends[0].clientMessageId, sends[1].clientMessageId, "Retry retains the original message identity");
      assert.match(sends[0].clientMessageId, /^[a-f0-9-]{36}$/);
      results.push({ test: "ambiguous send retry uses one message identity", width, theme, passed: true });

      holdNext = true;
      await draft.fill("Send this first");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await page.waitForFunction(() => document.querySelector('button[aria-label="Send"]').disabled);
      await draft.fill("Keep my next draft");
      // POST arrives before release; network can take longer than a render.
      await assert.doesNotReject(async () => { for (let i = 0; !release && i < 200; i++) await new Promise(resolve => setTimeout(resolve, 10)); assert.ok(release); });
      release(); release = undefined;
      await page.waitForFunction(() => !document.querySelector('button[aria-label="Send"]').disabled);
      assert.equal(await draft.inputValue(), "Keep my next draft");
      await page.getByRole("button", { name: "Thank you!", exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('button[aria-label="Send"]').disabled);
      assert.equal(await draft.inputValue(), "Keep my next draft", "Quick replies preserve the separately typed draft");
      results.push({ test: "text and quick reply preserve newer drafts", width, theme, passed: true });

      thread = { ...thread, messages: [message("m2", "Synthetic newer message")] };
      await refresh(page);
      await page.getByText("Synthetic newer message", { exact: true }).waitFor();
      assert.equal(await page.getByText("Synthetic first message", { exact: true }).count(), 1, "Poll retains the visible history outside its latest page");
      // Simulate a return after reassignment without changing the signed-in
      // account. The server's new privacy floor invalidates previous UI cache.
      thread = { ...thread, me: { ...thread.me, historyFrom: "2026-10-17T09:00:00.000Z" }, messages: [message("new-window", "Current assignment only")] };
      await refresh(page);
      await page.getByText("Current assignment only", { exact: true }).waitFor();
      assert.equal(await page.getByText("Synthetic first message", { exact: true }).count(), 0);
      assert.equal(await page.getByText("Synthetic newer message", { exact: true }).count(), 0);
      assert.equal(await draft.inputValue(), "");
      results.push({ test: "reconnect retains pages and changed privacy window clears cache", width, theme, passed: true });
      await checkThemeLayout(page, theme);
      await page.screenshot({ path: `${fixtures.output}/chat-${width}-${theme}.png`, fullPage: true });
      assert.deepEqual(errors, []);
    } finally { release?.(); await context.close(); }
  }
  assert.equal(results.length, 12);
  writeFileSync(`${fixtures.output}/source-hashes.json`, JSON.stringify(sourceHashes, null, 2));
  fixtures.report(results, 12);
  console.log(JSON.stringify({ checks: results.length, synthetic: true, passed: true, evidence: fixtures.output }));
} catch (error) {
  fixtures.report(results, 12);
  throw error;
} finally { await fixtures.browser.close(); }
