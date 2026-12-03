/**
 * Actual Admin Approvals component, bundled with synthetic queue and mutations.
 * Loopback only. No real accounts, documents, approval, or production calls.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const requireMobile = createRequire(new URL("../mobile/package.json", import.meta.url));
const { chromium } = requireMobile("playwright-core");
const root = fileURLToPath(new URL("..", import.meta.url));
const fixtures = {
  "lucide-react": "export const Loader2 = () => null, RefreshCw = () => null, ShieldCheck = () => null;",
  "@/components/ui/button": `import React from "react"; export const Button = ({ variant, size, ...props }) => React.createElement("button", props);`,
  "@/components/admin/application-documents": "export const ApplicationDocuments = () => null;",
  "@/components/admin/go-live-panel": "export const ConfirmPickup = () => null, GoLivePanel = () => null;",
  "@/components/admin/labels": "export const typeLabel = value => value;",
  "@/lib/store": `
    const merchant = { id: "fixture-merchant", businessName: "Synthetic shop", approvalStatus: "SUBMITTED", user: { name: "Fixture operator", email: "fixture@example.invalid", phone: "not-a-number" }, services: [], _count: { products: 1 }, proposalOnly: true, pickupVerified: false, declarations: { items: [], missingRequired: [] }, uploads: null };
    export async function apiFetch(path, options = {}) {
      if (path.endsWith("/document-access")) return Response.json({ ready: true });
      if (path !== "/api/admin/approvals") throw new Error("Unexpected fixture endpoint");
      if (options.method === "POST") {
        window.fixture.posts.push(JSON.parse(options.body));
        return Response.json({ updated: true });
      }
      if (window.fixture.fail) return Response.json({ error: "Synthetic queue unavailable" }, { status: 503 });
      return Response.json({ merchants: [merchant], drivers: [], pending: { merchants: 1, drivers: 0 } });
    }
  `,
};
const source = `import React from "react"; import {createRoot} from "react-dom/client";
import Page from "./app/admin/approvals/page.tsx";
createRoot(document.getElementById("root")).render(React.createElement(Page));`;
const output = await build({
  stdin: { contents: source, resolveDir: root, loader: "tsx" },
  bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"test"' },
  plugins: [{ name: "approvals-fixtures", setup(es) {
    es.onResolve({ filter: /^(@\/|lucide-react$)/ }, ({ path }) => {
      if (!Object.hasOwn(fixtures, path)) throw new Error("Unexpected unisolated import: " + path);
      return { path, namespace: "fixture" };
    });
    es.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ contents: fixtures[path], resolveDir: root, loader: "js" }));
  }}],
});
const server = createServer((req, res) => {
  if (req.url === "/fixture.js") { res.setHeader("Content-Type", "text/javascript"); res.end(output.outputFiles[0].text); return; }
  res.setHeader("Content-Type", "text/html");
  res.end('<!doctype html><meta charset="utf-8"><div id="root"></div><script>window.fixture={posts:[],fail:new URLSearchParams(location.search).has("fail")};</script><script src="/fixture.js"></script>');
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.SMOKE_CHROMIUM, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(4000);
  await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.goto(base);
  const note = page.getByRole("textbox", { name: "Reason or note" });
  await note.pressSequentially("Needs Tuesday stock check");
  assert.equal(await note.inputValue(), "Needs Tuesday stock check", "Typing must not remount the approval input");
  assert.equal(await note.evaluate(el => el === document.activeElement), true);
  await page.getByRole("button", { name: "Start review", exact: true }).click();
  assert.deepEqual(await page.evaluate(() => window.fixture.posts), [{ actor: "MERCHANT", id: "fixture-merchant", action: "review", note: "Needs Tuesday stock check" }]);
  await page.getByText("No approved stores are trading in this queue.").waitFor();
  await page.goto(base + "/?fail=1");
  await page.getByRole("alert").filter({ hasText: "Synthetic queue unavailable" }).waitFor();
  assert.equal(await page.getByLabel("Live stores with an unconfirmed pickup point").count(), 0);
  console.log("PASS: draft typing and review note, proposal-only pickup State, failed-load pickup state (synthetic localhost)");
} finally {
  try { await browser?.close(); } finally { server.close(); }
}
