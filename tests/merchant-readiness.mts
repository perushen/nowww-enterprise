import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { acceptanceOrigin, acceptancePhotoUrl, auditMerchantAcceptance, evaluateMerchantAcceptance } from "../lib/merchant-readiness";

const image = "https://storage.example.test/storage/v1/object/public/product-images/owner/product/00000000-0000-4000-8000-000000000001.webp";
function fixture() {
  const product = { id: "product", name: "Synthetic acceptance product — not for sale", price: 10, category: "grocery", aisle: "Pantry", priceConfirmed: true, imageUrl: image, available: true };
  return {
    merchant: { onboarded: true, vendor: { id: "vendor", approvalStatus: "APPROVED", proposalOnly: false, pickupVerified: true, user: { email: "private@example.invalid", phone: "private-phone", address: { address: "Synthetic test street", lat: -30, lng: 31 } }, products: [product] } },
    documents: { checklist: ["cipc", "id", "bank"].map(id => ({ id, required: true, uploaded: true, uploadedAt: "2026-10-11T10:00:00Z", linkIssuedAt: "2026-10-12T10:00:00Z", originalName: "private-document.pdf" })) },
    catalogue: { merchants: [{ id: "vendor", proposalOnly: false, productCount: 1, products: [structuredClone(product)] }] },
  };
}
const evaluate = (f: ReturnType<typeof fixture>) => evaluateMerchantAcceptance(f.merchant, f.documents, f.catalogue);
const failed = (f: ReturnType<typeof fixture>) => evaluate(f).checks.filter(c => !c.ok).map(c => c.id);

test("merchant acceptance reports current recorded setup without exposing private details", () => {
  const report = evaluate(fixture());
  assert.deepEqual(report.checks.filter(c => !c.ok), []);
  assert.deepEqual(report.counts, { products: 1, available: 1, hidden: 0, unconfirmed: 0, uploaded: 3, linksIssued: 3 });
  assert.doesNotMatch(JSON.stringify(report), /private|Synthetic test street|storage\.example/);
});
test("proposal activation, document review receipts and door verification remain independent gates", () => {
  const f = fixture();
  f.merchant.vendor.proposalOnly = true;
  f.merchant.vendor.pickupVerified = false;
  f.documents.checklist[0].linkIssuedAt = "2026-10-10T10:00:00Z";
  assert.deepEqual(failed(f), ["agreement_activation", "pickup_verified", "document_links_issued"]);
  f.documents.checklist[1].uploaded = false;
  assert.ok(failed(f).includes("required_uploads"));
});
test("invalid pickup coordinates and unconfirmed or invalid visible prices fail closed", () => {
  const f = fixture();
  f.merchant.vendor.user.address.lat = Infinity;
  f.merchant.vendor.products[0].priceConfirmed = false;
  f.merchant.vendor.products[0].price = NaN;
  assert.ok(failed(f).includes("pickup_saved"));
  assert.ok(failed(f).includes("catalogue"));
});
test("public shelf drift, missing products and truncated catalogue cannot certify merchant readiness", () => {
  const f = fixture();
  f.catalogue.merchants[0].products[0].price = 15;
  assert.ok(failed(f).includes("catalogue_matches"));
  f.catalogue.merchants[0].products[0].price = 10;
  f.catalogue.merchants[0].productCount = 301;
  assert.ok(failed(f).includes("catalogue_matches"));
  f.catalogue.merchants = [];
  assert.ok(failed(f).includes("public_storefront"));
});
test("origin and photo validation reject token-bearing URLs, illustrations and foreign product paths", () => {
  for (const raw of ["http://example.test", "https://user:token@example.test", "https://example.test?token=private", "https://example.test/api", "https://example.test#private"]) assert.throws(() => acceptanceOrigin(raw));
  const storage = acceptanceOrigin("https://storage.example.test");
  assert.equal(acceptancePhotoUrl(image, "product", storage)?.href, image);
  for (const url of ["https://evil.test/file.webp", "https://storage.example.test/images/storefront/brown-onions.webp", `${image}?token=private`, image.replace("/product/", "/other/"), image.replace("/owner/", "/../owner/")]) assert.equal(acceptancePhotoUrl(url, "product", storage), null);
});

function fakeFetch(f: ReturnType<typeof fixture>, options: { failMerchant?: boolean; emptyPhoto?: boolean } = {}) {
  const calls: Array<{ path: string; auth: string | null; method: string }> = [];
  const request: typeof fetch = async (url, init) => {
    const u = new URL(String(url));
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ path: u.pathname, auth, method: init?.method ?? "GET" });
    assert.equal(init?.redirect, "error");
    if (u.origin === "https://storage.example.test") return new Response(options.emptyPhoto ? "" : "synthetic-image-bytes", { headers: { "content-type": "image/webp" } });
    if (u.pathname === "/api/vendors/me") return Response.json(options.failMerchant ? { error: "private@example.invalid token-secret" } : f.merchant, { status: options.failMerchant ? 401 : 200 });
    if (u.pathname === "/api/onboarding/documents") return Response.json(f.documents);
    if (u.pathname === "/api/admin/document-access") return Response.json({ ready: true, sql: "private operator details" });
    if (u.pathname === "/api/vendors/catalog") return Response.json(f.catalogue);
    throw new Error("Unexpected request with private token-secret");
  };
  return { calls, request };
}
test("audit uses GET only, scopes credentials to their own API reads and retains explicit UAT gates", async () => {
  const { calls, request } = fakeFetch(fixture());
  const result = await auditMerchantAcceptance({ base: acceptanceOrigin("https://app.example.test"), merchantToken: "merchant-secret", operatorToken: "operator-secret", storageOrigin: acceptanceOrigin("https://storage.example.test"), fetch: request });
  assert.equal(result.status, "CHECKS_PASSED_UAT_REQUIRED");
  assert.ok(result.manualGates.some(g => g.includes("documents opened")));
  assert.ok(calls.every(c => c.method === "GET"));
  assert.ok(calls.filter(c => c.path.includes("catalog") || c.path.includes("storage")).every(c => c.auth === null));
  assert.equal(calls.find(c => c.path === "/api/admin/document-access")?.auth, "Bearer operator-secret");
  assert.doesNotMatch(JSON.stringify(result), /private|secret|storage\.example|Synthetic test street/);
});
test("expired merchant session is visible without leaking server errors or certifying another account", async () => {
  const { request } = fakeFetch(fixture(), { failMerchant: true });
  const result = await auditMerchantAcceptance({ base: acceptanceOrigin("https://app.example.test"), merchantToken: "token-secret", fetch: request });
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.checks.find(c => c.id === "merchant_read")?.ok, false);
  assert.doesNotMatch(JSON.stringify(result), /private@example|token-secret/);
});
test("empty served images and absent bindings are blockers, never a successful upload claim", async () => {
  const { request } = fakeFetch(fixture(), { emptyPhoto: true });
  const result = await auditMerchantAcceptance({ base: acceptanceOrigin("https://app.example.test"), merchantToken: "merchant-secret", operatorToken: "operator-secret", storageOrigin: acceptanceOrigin("https://storage.example.test"), fetch: request });
  assert.equal(result.checks.find(c => c.id === "merchant_photo_served")?.ok, false);
  const publicOnly = await auditMerchantAcceptance({ base: acceptanceOrigin("https://app.example.test"), fetch: request });
  assert.equal(publicOnly.status, "BLOCKED");
  assert.equal(publicOnly.publicSummary.stores, 1);
  assert.equal(publicOnly.counts, null);
});

test("the actual acceptance command is GET-only, prints redacted JSON and exits according to checks", async () => {
  const f = fixture();
  const requests: Array<{ method: string; path: string; auth?: string }> = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url!, "http://localhost").pathname;
    requests.push({ method: req.method!, path, auth: req.headers.authorization });
    res.setHeader("Content-Type", "application/json");
    if (req.method !== "GET") { res.writeHead(405); res.end(); return; }
    if (path === "/api/vendors/me") res.end(JSON.stringify(f.merchant));
    else if (path === "/api/onboarding/documents") res.end(JSON.stringify(f.documents));
    else if (path === "/api/admin/document-access") res.end(JSON.stringify({ ready: true, sql: "private operator detail" }));
    else if (path === "/api/vendors/catalog") res.end(JSON.stringify(f.catalogue));
    else if (path.includes("/storage/")) { res.setHeader("Content-Type", "image/webp"); res.end("synthetic bytes"); }
    else { res.writeHead(404); res.end(JSON.stringify({ error: "private unexpected URL" })); }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  f.merchant.vendor.products[0].imageUrl = image.replace("https://storage.example.test", base);
  f.catalogue.merchants[0].products[0].imageUrl = f.merchant.vendor.products[0].imageUrl;
  const run = (configured: boolean) => new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("../scripts/merchant-preflight.mts", import.meta.url))], {
      env: { ...process.env, NODE_USE_ENV_PROXY: "", SMOKE_BASE_URL: base, NEXT_PUBLIC_SUPABASE_URL: base, MERCHANT_ACCEPTANCE_TOKEN: configured ? "synthetic-merchant-secret" : "", MERCHANT_ACCEPTANCE_OPERATOR_TOKEN: configured ? "synthetic-operator-secret" : "" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "", stderr = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("Acceptance command timed out")); }, 10000);
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
  try {
    const passed = await run(true);
    assert.equal(passed.code, 0, passed.stderr);
    assert.equal(JSON.parse(passed.stdout).status, "CHECKS_PASSED_UAT_REQUIRED");
    assert.doesNotMatch(passed.stdout + passed.stderr, /private@example|private operator|synthetic-merchant-secret|synthetic-operator-secret/);
    const blocked = await run(false);
    assert.equal(blocked.code, 1);
    assert.equal(JSON.parse(blocked.stdout).status, "BLOCKED");
    assert.ok(requests.every(r => r.method === "GET"));
    assert.ok(requests.filter(r => r.path.includes("catalog") || r.path.includes("storage")).every(r => !r.auth));
    assert.ok(requests.every(r => !r.path.includes("/approvals/documents") && !r.path.includes("/cron/") && !r.path.includes("/go-live")));
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
