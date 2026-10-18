import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launchFixtures, fixtureContext, json, base, checkThemeLayout } from "./browser-fixtures.mjs";

const fixtures = await launchFixtures("noah-support-browser");
const root = fileURLToPath(new URL("../", import.meta.url));
const sourceManifest = Object.fromEntries(["components/agent/noah-support-action.tsx", "lib/noah/support-action-contract.ts", "lib/store.ts", "scripts/verify-noah-support-browser.mjs"].map(path => [path, createHash("sha256").update(readFileSync(new URL("../" + path, import.meta.url))).digest("hex")]));
const initial = { kind: "support", ownerId: "synthetic-a", operationId: "noah_support_" + "a".repeat(64), token: "synthetic-initial-signed-token", expiresAt: Date.now() + 600_000, category: "REFUND", subject: "Wrong item received", body: "I received a wrong item. Please review my order.", bookingId: "synthetic-order" };
const reviewed = { ...initial, operationId: "noah_support_" + "b".repeat(64), token: "synthetic-reviewed-signed-token" };
const receipt = { operationId: reviewed.operationId, reference: "NW-234567", status: "OPEN" };
const key = "nowww:noah-support-pending:synthetic-a";
const results = [];
const compiled = await build({
  stdin: { resolveDir: root, sourcefile: "noah-support-fixture.tsx", loader: "tsx", contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {NoahSupportAction,NoahSupportRecovery} from './components/agent/noah-support-action';
    import {useSession} from './lib/store'; const root=createRoot(document.getElementById('main-content'));
    window.fixture={account:id=>useSession.getState().setProfile({userId:id,role:'USER',name:'Synthetic '+id,email:id+'@example.test',city:'',location:null})};
    window.fixture.account('synthetic-a');
    root.render(<>{!window.recoveryOnly&&<NoahSupportAction draft={${JSON.stringify(initial)}}/>}<NoahSupportRecovery/></>);` },
  bundle: true, write: false, platform: "browser", format: "iife", outfile: `${fixtures.output}/fixture.js`, jsx: "automatic", logLevel: "silent", define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "next-link-boundary", setup(builder) {
    builder.onResolve({ filter: /^next\/link$/ }, () => ({ path: "next/link", namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "jsx", resolveDir: root, contents: `import React from 'react';export default function Link({href,...props}){return <a href={href} {...props}/>}` }));
  } }],
});
const javascript = compiled.outputFiles.find(file => file.path.endsWith(".js")).text;
const css = compiled.outputFiles.find(file => file.path.endsWith(".css"))?.text || "";
let globalStyles;
async function open(width = 390, theme = "light", onlyRecovery = false) {
  const fixture = await fixtureContext(fixtures.browser, width, theme);
  const { page, context } = fixture;
  if (!globalStyles) {
    const shell = await page.request.get(new URL("/agent", base).href);
    assert.equal(shell.status(), 200);
    globalStyles = [...(await shell.text()).matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(match => match[0]).join("");
    assert.ok(globalStyles, "Use the app's real compiled theme CSS");
  }
  await context.addInitScript(({ onlyRecovery, key, reviewed }) => { window.recoveryOnly = onlyRecovery; if (onlyRecovery) localStorage.setItem(key, reviewed.operationId); }, { onlyRecovery, key, reviewed });
  await page.route("**/__noah-support.js", route => route.fulfill({ contentType: "text/javascript", body: javascript }));
  await page.route("**/__noah-support-fixture", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en" data-theme="${theme}"><head>${globalStyles}<style>${css}</style></head><body><main id="main-content" style="max-width:700px;margin:20px auto;padding:16px"></main><script src="/__noah-support.js"></script></body></html>` }));
  await page.goto(new URL("/__noah-support-fixture", base).href);
  await page.waitForFunction(() => !!window.fixture);
  return fixture;
}
async function review(page, handler = route => json(route, { draft: reviewed })) {
  await page.route("**/api/agent/support", handler);
  await page.getByRole("button", { name: "Review report", exact: true }).click();
  await page.getByRole("button", { name: "Confirm and send report", exact: true }).waitFor();
}
try {
  for (const width of [390, 1280]) for (const theme of ["light", "dark"]) {
    const { context, page, errors } = await open(width, theme);
    try {
      const calls = [];
      await page.getByLabel("Summary", { exact: true }).fill("Corrected summary before submission");
      await review(page, async route => {
        const request = route.request().postDataJSON(); calls.push(request);
        if (request.operation === "prepare") {
          assert.equal(request.args.subject, "Corrected summary before submission");
          assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null);
          return json(route, { draft: { ...reviewed, ...request.args } });
        }
        assert.equal(request.token, reviewed.token); assert.equal(request.confirmed, true);
        assert.equal(await page.evaluate(key => localStorage.getItem(key), key), reviewed.operationId, "Opaque recovery ID must precede confirmation HTTP");
        const storage = await page.evaluate(() => JSON.stringify(localStorage));
        assert.doesNotMatch(storage, /synthetic-reviewed-signed-token|wrong item|Corrected summary/);
        return json(route, { receipt });
      });
      assert.equal(calls.length, 1);
      assert.equal(await page.getByLabel("Summary", { exact: true }).isEditable(), false);
      await checkThemeLayout(page, theme);
      await page.screenshot({ path: `${fixtures.output}/review-${width}-${theme}.png`, fullPage: true });
      await page.getByRole("button", { name: "Confirm and send report", exact: true }).click();
      await page.getByRole("heading", { name: "Support report received", exact: true }).waitFor();
      assert.equal(calls.length, 2);
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null);
      assert.deepEqual(errors, []);
      results.push({ test: "edit → signed review → explicit confirm → authoritative receipt; no private draft storage", width, theme, passed: true });
    } finally { await context.close(); }
  }
  for (const theme of ["light", "dark"]) {
    const { context, page, errors } = await open(390, theme, true);
    try {
      let checks = 0;
      await page.route("**/api/agent/support?*", route => ++checks === 1 ? json(route, { outcome: "unknown" }, 404) : json(route, { receipt }));
      await page.getByRole("button", { name: "Check original report", exact: true }).click();
      await page.getByText("The original report is not confirmed yet.", { exact: false }).waitFor();
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), reviewed.operationId);
      await page.getByRole("button", { name: "Check original report", exact: true }).click();
      await page.getByText("Support received report NW-234567.", { exact: false }).waitFor();
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null);
      assert.deepEqual(errors, []); results.push({ test: "reload recovery is read-only; 404 retains original ID, exact receipt clears", theme, passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await open();
    try {
      let confirmations = 0;
      await review(page, route => route.request().postDataJSON().operation === "prepare" ? json(route, { draft: reviewed }) : ++confirmations === 1 ? route.abort() : json(route, { error: "Expired review", outcome: "rejected" }, 409));
      await page.getByRole("button", { name: "Confirm and send report", exact: true }).click();
      await page.getByText("The result is unknown.", { exact: false }).waitFor();
      await page.getByRole("button", { name: "Retry this exact submission", exact: true }).click();
      await page.getByText("Expired review", { exact: true }).waitFor();
      assert.equal(confirmations, 2);
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), reviewed.operationId, "Later refusal cannot disprove the earlier unknown commit");
      assert.equal(await page.getByRole("button", { name: "Edit report", exact: true }).isDisabled(), true);
      assert.deepEqual(errors, []); results.push({ test: "lost response then rejected retry preserves original action and blocks edits", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await open();
    try {
      let confirmations = 0;
      await review(page, route => route.request().postDataJSON().operation === "prepare" ? json(route, { draft: reviewed }) : (confirmations++, json(route, { receipt })));
      await page.evaluate(() => { const original = Storage.prototype.setItem; Storage.prototype.setItem = function(key, value) { if (key.startsWith("nowww:noah-support-pending:")) throw new DOMException("Synthetic storage denied", "QuotaExceededError"); return original.call(this, key, value); }; });
      await page.getByRole("button", { name: "Confirm and send report", exact: true }).click();
      await page.getByText("No new submission was sent.", { exact: false }).waitFor();
      assert.equal(confirmations, 0);
      assert.deepEqual(errors, []); results.push({ test: "unavailable durable recovery storage fails closed before HTTP submission", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await open();
    try {
      let release;
      await review(page, async route => {
        if (route.request().postDataJSON().operation === "prepare") return json(route, { draft: reviewed });
        await new Promise(resolve => release = resolve);
        return json(route, { receipt }).catch(() => {});
      });
      await page.getByRole("button", { name: "Confirm and send report", exact: true }).click();
      await page.waitForFunction(key => !!localStorage.getItem(key), key);
      await page.evaluate(() => window.fixture.account("synthetic-b"));
      await page.getByText("Start a new report for your current account.", { exact: true }).waitFor();
      assert.equal(await page.getByLabel("What happened", { exact: true }).count(), 0);
      assert.equal(await page.getByRole("heading", { name: "Check your previous support submission", exact: true }).count(), 0);
      if (release) release();
      await page.waitForTimeout(100);
      assert.equal(await page.getByRole("heading", { name: "Support report received", exact: true }).count(), 0);
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), reviewed.operationId, "Old account's late response cannot clear its recovery marker under new identity");
      assert.deepEqual(errors, []); results.push({ test: "account switch hides prior recovery and ignores previous owner's late receipt", passed: true });
    } finally { await context.close(); }
  }
} finally {
  await fixtures.browser.close();
  writeFileSync(`${fixtures.output}/report.json`, JSON.stringify({ synthetic: true, actualComponents: ["NoahSupportAction", "NoahSupportRecovery", "useSession"], mockedBoundaries: ["Next Link", "support HTTP responses"], realDatabaseVerified: false, liveProvidersVerified: false, sourceManifest, expectedChecks: 9, complete: results.length === 9, results }, null, 2));
}
assert.equal(results.length, 9);
console.log(`PASS ${results.length} actual-component support browser groups; evidence ${fixtures.output}`);
