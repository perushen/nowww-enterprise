import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { acceptanceOrigin, acceptancePhotoUrl, auditMerchantAcceptance, evaluateMerchantAcceptance } from "../lib/merchant-readiness";

const image = "https://storage.example.test/storage/v1/object/public/product-images/owner/product/00000000-0000-4000-8000-000000000001.webp";
// Synthetic 2×2 colour swatches, encoded by a local image library.
const samples = {
  jpg: Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDCooor7w+TP//Z","base64"),
  png: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGOUy7vDwMDAxMDAwMDAAAAQTAFs6bESwQAAAABJRU5ErkJggg==","base64"),
  webp: Buffer.from("UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoCAAIAAUAmJaACdLoB+AADsAD+7nZ//srH0rH0rH7wX/z8zu3F/OYAAAA=","base64"),
};
function fixture() {
  const product = { id: "product", name: "Synthetic acceptance product — not for sale", price: 10, category: "grocery", aisle: "Pantry", servedHot: false, description: "One sealed pack", priceConfirmed: true, imageUrl: image, available: true };
  return {
    merchant: { onboarded: true, vendor: { id: "vendor", userId: "app-owner", approvalStatus: "APPROVED", proposalOnly: false, pickupVerified: true, user: { email: "private@example.invalid", phone: "private-phone", address: { address: "Synthetic test street", lat: -30, lng: 31 } }, products: [product] } },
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
  assert.equal(acceptancePhotoUrl(image, "product", storage, "owner")?.href, image);
  assert.equal(acceptancePhotoUrl(image, "product", storage, undefined), null);
  assert.equal(acceptancePhotoUrl(image, "product", storage, "another-owner"), null);
  for (const url of ["https://evil.test/file.webp", "https://storage.example.test/images/storefront/brown-onions.webp", `${image}?token=private`, image.replace("/product/", "/other/"), image.replace("/owner/", "/../owner/"), image.replace("/owner/", "/different-owner/")]) assert.equal(acceptancePhotoUrl(url, "product", storage, "owner"), null);
});

const selfReceipt = () => ({ mode: "supabase", user: {id: "app-owner", role: "VENDOR", supabaseId: "owner", vendorProfile: {id: "vendor", userId: "app-owner"}}, portals: {merchant: true} });
function fakeFetch(f: ReturnType<typeof fixture>, options: { failMerchant?: boolean; emptyPhoto?: boolean; self?: unknown; selfStatus?: number; photoResponse?: () => Response } = {}) {
  const calls: Array<{ path: string; auth: string | null; method: string }> = [];
  const request: typeof fetch = async (url, init) => {
    const u = new URL(String(url));
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ path: u.pathname, auth, method: init?.method ?? "GET" });
    assert.equal(init?.redirect, "error");
    if (u.origin === "https://storage.example.test") return options.photoResponse?.() ?? new Response(options.emptyPhoto ? new Uint8Array() : Uint8Array.from(samples.webp), { headers: { "content-type": "image/webp" } });
    if (u.pathname === "/api/me") return Response.json(options.self ?? selfReceipt(), {status: options.selfStatus ?? 200});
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
  assert.equal(calls.find(c => c.path === "/api/me")?.auth, "Bearer merchant-secret");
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
  let corruptPhoto = false;
  const server = createServer((req, res) => {
    const path = new URL(req.url!, "http://localhost").pathname;
    requests.push({ method: req.method!, path, auth: req.headers.authorization });
    res.setHeader("Content-Type", "application/json");
    if (req.method !== "GET") { res.writeHead(405); res.end(); return; }
    if (path === "/api/vendors/me") res.end(JSON.stringify(f.merchant));
    else if (path === "/api/me") res.end(JSON.stringify(selfReceipt()));
    else if (path === "/api/onboarding/documents") res.end(JSON.stringify(f.documents));
    else if (path === "/api/admin/document-access") res.end(JSON.stringify({ ready: true, sql: "private operator detail" }));
    else if (path === "/api/vendors/catalog") res.end(JSON.stringify(f.catalogue));
    else if (path.includes("/storage/")) { res.setHeader("Content-Type", "image/webp"); res.end(corruptPhoto ? "synthetic bytes" : samples.webp); }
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
    corruptPhoto = true;
    const corrupt = await run(true);
    assert.equal(corrupt.code, 1, corrupt.stderr);
    assert.equal(JSON.parse(corrupt.stdout).checks.find((c: {id: string}) => c.id === "merchant_photo_served")?.ok, false);
    corruptPhoto = false;
    const start = requests.length;
    f.merchant.vendor.products[0].imageUrl = f.merchant.vendor.products[0].imageUrl.replace("/owner/", "/foreign-owner/");
    f.catalogue.merchants[0].products[0].imageUrl = f.merchant.vendor.products[0].imageUrl;
    const wrongOwner = await run(true);
    assert.equal(wrongOwner.code, 1, wrongOwner.stderr);
    assert.equal(JSON.parse(wrongOwner.stdout).status, "BLOCKED");
    assert.equal(JSON.parse(wrongOwner.stdout).checks.find((c: {id: string}) => c.id === "merchant_photo_served")?.ok, false);
    assert.ok(!requests.slice(start).some(r => r.path.includes("/storage/")));
    assert.doesNotMatch(wrongOwner.stdout + wrongOwner.stderr, /foreign-owner|app-owner|private@example|synthetic-merchant-secret/);
    assert.ok(requests.every(r => r.method === "GET"));
    assert.ok(requests.filter(r => r.path.includes("catalog") || r.path.includes("storage")).every(r => !r.auth));
    assert.ok(requests.every(r => !r.path.includes("/approvals/documents") && !r.path.includes("/cron/") && !r.path.includes("/go-live")));
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("duplicate or untyped private shelves and duplicate public rows cannot pass", () => {
  const duplicate = fixture();
  duplicate.merchant.vendor.products.push(structuredClone(duplicate.merchant.vendor.products[0]));
  duplicate.catalogue.merchants[0].products.push(structuredClone(duplicate.catalogue.merchants[0].products[0]));
  duplicate.catalogue.merchants[0].productCount=2;
  assert.ok(failed(duplicate).includes("catalogue_matches"));
  const untyped = fixture();
  Object.assign(untyped.merchant.vendor.products[0], { available: "true" });
  untyped.merchant.vendor.products.push({...fixture().merchant.vendor.products[0],id:"other"});
  untyped.catalogue.merchants[0].products=[structuredClone(untyped.merchant.vendor.products[1])];
  assert.ok(failed(untyped).includes("catalogue"));
  const publicDuplicate=fixture();
  publicDuplicate.catalogue.merchants.push(structuredClone(publicDuplicate.catalogue.merchants[0]));
  assert.ok(failed(publicDuplicate).includes("public_storefront"));
});

test("fractional cent prices and contradictory required-document receipts are blocked", () => {
  const f=fixture();
  f.merchant.vendor.products[0].price=10.001;
  f.catalogue.merchants[0].products[0].price=10.001;
  assert.ok(failed(f).includes("catalogue"));
  const doc=fixture();
  doc.documents.checklist.push({...doc.documents.checklist[0],uploaded:false});
  assert.ok(failed(doc).includes("required_uploads"));
  const future=fixture();
  future.documents.checklist[0].uploadedAt="2099-01-01T12:00:00.000Z";
  future.documents.checklist[0].linkIssuedAt="2099-01-01T12:00:00.000Z";
  assert.ok(failed(future).includes("required_uploads"));
});

test("pending or mislabeled merchant-read responses cannot certify readiness", async () => {
  for(const status of [202,206,200]){
    const f=fixture(),base=acceptanceOrigin("https://app.example.test");
    const {request}=fakeFetch(f);
    const fetchHealth:typeof fetch=async(url,init)=>new URL(String(url)).pathname==="/api/vendors/me"
      ?new Response(JSON.stringify(f.merchant),{status,headers:{"content-type":status===200?"text/plain":"application/json"}})
      :request(url,init);
    const r=await auditMerchantAcceptance({base,merchantToken:"merchant-secret",operatorToken:"operator-secret",storageOrigin:acceptanceOrigin("https://storage.example.test"),fetch:fetchHealth});
    assert.equal(r.status,"BLOCKED");
    assert.equal(r.checks.find(c=>c.id==="merchant_read")?.ok,false);
  }
});

test("public/private shelf must agree on the precise description and hot-food serving condition", () => {
  const f=fixture();
  Object.assign(f.catalogue.merchants[0].products[0], {description:"Two loose packs"});
  assert.ok(failed(f).includes("catalogue_matches"));
  f.catalogue.merchants[0].products[0].description=f.merchant.vendor.products[0].description;
  f.catalogue.merchants[0].products[0].servedHot=true;
  assert.ok(failed(f).includes("catalogue_matches"));
  f.merchant.vendor.products[0].servedHot=true;
  assert.deepEqual(failed(f), []);
});
test("an absent or untyped serving mode or description cannot pass as a matching shelf", () => {
  for(const [key,value] of [["servedHot",undefined],["servedHot","false"],["description",undefined],["description",{}],["aisle",undefined],["category",""]] as const){
    const f=fixture();
    Object.assign(f.merchant.vendor.products[0],{[key]:value});
    Object.assign(f.catalogue.merchants[0].products[0],{[key]:value});
    assert.ok(failed(f).includes("catalogue_matches"), String(key));
  }
  const nullable=fixture();
  Object.assign(nullable.merchant.vendor.products[0],{description:null,aisle:null});
  Object.assign(nullable.catalogue.merchants[0].products[0],{description:null,aisle:null});
  assert.deepEqual(failed(nullable),[]);
});
test("public availability is optional in the route projection, but if supplied must be true",()=>{
  const f=fixture();
  for(const available of ["true",0,null,false]){
    Object.assign(f.catalogue.merchants[0].products[0],{available});
    assert.ok(failed(f).includes("catalogue_matches"));
  }
  delete (f.catalogue.merchants[0].products[0] as {available?:unknown}).available;
  assert.deepEqual(failed(f),[]);
});

test("photo evidence rejects a matching product URL under another authenticated storage owner", async () => {
  const f = fixture();
  f.merchant.vendor.products[0].imageUrl = image.replace("/owner/", "/different-owner/");
  f.catalogue.merchants[0].products[0].imageUrl = f.merchant.vendor.products[0].imageUrl;
  const { calls, request } = fakeFetch(f);
  const result = await auditMerchantAcceptance({base: acceptanceOrigin("https://app.example.test"), merchantToken:"merchant-secret", operatorToken:"operator-secret", storageOrigin:acceptanceOrigin("https://storage.example.test"), fetch:request});
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.checks.find(c=>c.id==="merchant_photo_served")?.ok,false);
  assert.ok(!calls.some(c=>c.path.includes("/storage/")));
});
test("exact current full merchant identity is required before checking a storage object", async()=>{
  for (const self of [
    { ...selfReceipt(), mode: "demo" },
    {...selfReceipt(), user:{...selfReceipt().user,role:"ADMIN"}},
    {...selfReceipt(), user:{...selfReceipt().user,id:"other-user"}},
    {...selfReceipt(), user:{...selfReceipt().user,supabaseId:null}},
    {...selfReceipt(), user:{...selfReceipt().user,vendorProfile:{id:"other-vendor",userId:"app-owner"}}},
    {...selfReceipt(), user:{...selfReceipt().user,vendorProfile:{id:"vendor",userId:"foreign-user"}}},
    { ...selfReceipt(), portals:{merchant:false} }
  ]) {
    const {calls,request}=fakeFetch(fixture(),{self});
    const result=await auditMerchantAcceptance({base:acceptanceOrigin("https://app.example.test"),merchantToken:"merchant-secret",operatorToken:"operator-secret",storageOrigin:acceptanceOrigin("https://storage.example.test"),fetch:request});
    assert.equal(result.status,"BLOCKED");
    assert.equal(result.checks.find(c=>c.id==="photo_owner")?.ok,false);
    assert.ok(!calls.some(c=>c.path.includes("/storage/")));
  }
});
test("a pending self receipt does not establish photo ownership, and identity is never printed",async()=>{
  const {calls,request}=fakeFetch(fixture(),{selfStatus:202});
  const result=await auditMerchantAcceptance({base:acceptanceOrigin("https://app.example.test"),merchantToken:"merchant-secret",operatorToken:"operator-secret",storageOrigin:acceptanceOrigin("https://storage.example.test"),fetch:request});
  assert.equal(result.status,"BLOCKED");
  assert.equal(result.checks.find(c=>c.id==="photo_owner")?.ok,false);
  assert.ok(!calls.some(c=>c.path.includes("/storage/")));
  assert.equal(calls.find(c=>c.path==="/api/me")?.auth,"Bearer merchant-secret");
  assert.doesNotMatch(JSON.stringify(result),/app-owner|merchant-secret|private@example/);
});

const imageTypes = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;
async function auditPhoto(ext: keyof typeof samples, photoResponse: () => Response) {
  const f = fixture();
  f.merchant.vendor.products[0].imageUrl = image.replace(/\.webp$/, "." + ext);
  f.catalogue.merchants[0].products[0].imageUrl = f.merchant.vendor.products[0].imageUrl;
  const {request,calls}=fakeFetch(f,{photoResponse});
  const result=await auditMerchantAcceptance({base:acceptanceOrigin("https://app.example.test"),merchantToken:"merchant-secret",operatorToken:"operator-secret",storageOrigin:acceptanceOrigin("https://storage.example.test"),fetch:request});
  assert.ok(calls.some(c=>c.path.includes("/storage/") && !c.auth));
  return result;
}
const photoPassed = (r: Awaited<ReturnType<typeof auditPhoto>>) => r.checks.find(c=>c.id==="merchant_photo_served")?.ok;
function chunked(bytes: Uint8Array, mime: string, step = 3) {
  return new Response(new ReadableStream<Uint8Array>({start(controller) {
    for (let i=0;i<bytes.length;i+=step) controller.enqueue(bytes.slice(i,i+step));
    controller.close();
  }}),{headers:{"content-type":mime}});
}
test("bounded photo evidence accepts complete JPEG, PNG and WebP including split headers", async()=>{
  for(const ext of Object.keys(samples) as (keyof typeof samples)[]) {
    const data=Uint8Array.from(samples[ext]);
    const r=await auditPhoto(ext,()=>chunked(data,imageTypes[ext]));
    assert.equal(photoPassed(r),true,ext);
    assert.equal(r.status,"CHECKS_PASSED_UAT_REQUIRED");
  }
});
test("photo MIME and issued extension must agree with actual complete structural image bytes", async()=>{
  const checks: Array<{ext:keyof typeof samples, bytes:Uint8Array, mime:string}>=[
    {ext:"webp",bytes:Uint8Array.from(Buffer.from("not an image")),mime:"image/webp"},
    {ext:"webp",bytes:Uint8Array.from(samples.png),mime:"image/webp"},
    {ext:"webp",bytes:Uint8Array.from(samples.png),mime:"image/png"},
    {ext:"png",bytes:Uint8Array.from(samples.png.subarray(0,33)),mime:"image/png"},
    {ext:"jpg",bytes:Uint8Array.from(samples.jpg.subarray(0,-2)),mime:"image/jpeg"},
    {ext:"webp",bytes:Uint8Array.from(samples.webp.subarray(0,-1)),mime:"image/webp"},
    {ext:"png",bytes:Uint8Array.from(Buffer.concat([samples.png,Buffer.from("trail")])),mime:"image/png"}
  ];
  for(const {ext,bytes,mime} of checks) {
    const r=await auditPhoto(ext,()=>chunked(bytes,mime));
    assert.equal(photoPassed(r),false,ext+":"+mime+":"+bytes.length);
    assert.equal(r.status,"BLOCKED");
  }
});
test("photo count rejects inconsistent length, encoding and oversized declared or streamed bodies",async()=>{
  const badHeaders: Array<Record<string, string>> = [
    {"content-length": "1"},{"content-length": String(samples.webp.length + 1)},{"content-length": String(5*1024*1024+1)},{"content-length":"bad"},{"content-encoding":"gzip"}
  ];
  for(const headers of badHeaders) {
    const r=await auditPhoto("webp",()=>new Response(Uint8Array.from(samples.webp),{headers:{"content-type":"image/webp",...headers}}));
    assert.equal(photoPassed(r),false,JSON.stringify(headers));
  }
  let cancelled=false;
  const r=await auditPhoto("webp",()=>new Response(new ReadableStream<Uint8Array>({
    start(c){ c.enqueue(Uint8Array.from(samples.webp));c.enqueue(new Uint8Array(5*1024*1024)); },
    cancel(){ cancelled=true; }
  }),{headers:{"content-type":"image/webp"}}));
  assert.equal(photoPassed(r),false);
  assert.equal(cancelled,true);
  assert.equal(r.status,"BLOCKED");
});

test("a complete-looking initial chunk followed by a broken stream or HTTP partial cannot certify a photo",async()=>{
  const interrupted=await auditPhoto("webp",()=>new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(Uint8Array.from(samples.webp)); },
    pull(controller) { controller.error(new Error("private-storage-error")); }
  }),{headers:{"content-type":"image/webp"}}));
  assert.equal(photoPassed(interrupted),false);
  assert.doesNotMatch(JSON.stringify(interrupted),/private-storage-error/);
  const partial=await auditPhoto("webp",()=>new Response(Uint8Array.from(samples.webp),{status:206,headers:{"content-type":"image/webp"}}));
  assert.equal(photoPassed(partial),false);
});

test("synthetic progressive JPEG and lossless WebP still qualify as complete containers",async()=>{
  for (const sample of [
    {ext:"jpg" as const,bytes:Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wgARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAVAQEBAAAAAAAAAAAAAAAAAAACBv/aAAwDAQACEAMQAAABkBVf/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABAH/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=","base64")},
    {ext:"webp" as const,bytes:Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAdQhXJXq/+BiOh/AAA=","base64")}
  ]) {
    const r=await auditPhoto(sample.ext,()=>chunked(Uint8Array.from(sample.bytes),imageTypes[sample.ext],5));
    assert.equal(photoPassed(r),true,sample.ext);
  }
});
