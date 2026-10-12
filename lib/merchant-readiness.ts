import { MERCHANT_DOC_CHECKLIST } from "./onboarding";

type Row = Record<string, unknown>;
const object = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.map(object) : [];
const timestamp = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));

export type MerchantAcceptanceCheck = { id: string; ok: boolean; detail: string };

/** Summaries only: never return owner details, document names, paths or prices. */
export function evaluateMerchantAcceptance(merchantPayload: unknown, documentsPayload: unknown, cataloguePayload: unknown) {
  const vendor = object(object(merchantPayload).vendor);
  const products = rows(vendor.products);
  const available = products.filter(p => p.available === true);
  const address = object(object(vendor.user).address);
  const docs = rows(object(documentsPayload).checklist);
  const publicMerchant = rows(object(cataloguePayload).merchants).find(m => m.id === vendor.id);
  const publicProducts = rows(publicMerchant?.products);
  const required = MERCHANT_DOC_CHECKLIST.filter(c => c.required);
  const uploaded = required.filter(c => docs.some(d => d.id === c.id && d.required === true && d.uploaded === true && timestamp(d.uploadedAt)));
  const linksIssued = uploaded.filter(c => docs.some(d => d.id === c.id && timestamp(d.linkIssuedAt) && Date.parse(String(d.linkIssuedAt)) >= Date.parse(String(d.uploadedAt))));
  const unconfirmed = available.filter(p => p.priceConfirmed !== true).length;
  const invalid = available.filter(p => typeof p.price !== "number" || !Number.isFinite(p.price) || p.price <= 0 || typeof p.name !== "string" || !p.name.trim()).length;
  const checks: MerchantAcceptanceCheck[] = [];
  const check = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail });
  check("account", typeof vendor.id === "string" && Boolean(vendor.id) && object(merchantPayload).onboarded === true, "The authenticated merchant must have a store account");
  check("approval", vendor.approvalStatus === "APPROVED", "An operator must approve the application after document review");
  check("agreement_activation", vendor.proposalOnly === false, "A proposal remains closed until the merchant agrees and the operator uses the existing go-live checks");
  check("pickup_saved", typeof address.address === "string" && Boolean(address.address.trim()) && typeof address.lat === "number" && Number.isFinite(address.lat) && Math.abs(address.lat) <= 90 && typeof address.lng === "number" && Number.isFinite(address.lng) && Math.abs(address.lng) <= 180, "A pickup address and valid numeric pin must be saved; coordinates are not printed");
  check("pickup_verified", vendor.pickupVerified === true, "An operator must confirm the pin at the shop door");
  check("required_uploads", uploaded.length === required.length, `${uploaded.length}/${required.length} required merchant document uploads recorded; this does not establish document validity`);
  check("document_links_issued", linksIssued.length === required.length, `${linksIssued.length}/${required.length} latest required uploads have an operator link receipt; issuing a link does not prove the file was read`);
  check("catalogue", available.length > 0 && invalid === 0 && unconfirmed === 0, `${available.length} available products, ${unconfirmed} unconfirmed prices, ${invalid} invalid names/prices; verify availability with the merchant`);
  check("public_storefront", Boolean(publicMerchant) && publicMerchant?.proposalOnly === false, "The store must appear in the current public pilot scope with ordering activated");
  // A storefront is capped at 300. A truncated read cannot establish that the
  // complete public shelf matches the merchant's own catalogue.
  const complete = publicMerchant?.productCount === publicProducts.length && publicProducts.length === available.length;
  const matches = complete && available.every(p => publicProducts.some(q => q.id === p.id && q.name === p.name && q.price === p.price && q.priceConfirmed === true && q.category === p.category && (q.aisle ?? null) === (p.aisle ?? null) && (!p.imageUrl || q.imageUrl === p.imageUrl)));
  check("catalogue_matches", Boolean(publicMerchant) && matches, "The complete public shelf must match the merchant's available products, names, prices, aisles and uploaded photos; a truncated shelf fails closed");
  return { checks, counts: { products: products.length, available: available.length, hidden: products.filter(p => p.available === false).length, unconfirmed, uploaded: uploaded.length, linksIssued: linksIssued.length }, vendorId: typeof vendor.id === "string" ? vendor.id : null };
}

export function acceptanceOrigin(raw: string): URL {
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) {
    throw new Error("Use an HTTPS origin or loopback HTTP origin without credentials, path, query or fragment");
  }
  return url;
}

/** Only fetch an application-issued product photo, never an arbitrary URL. */
export function acceptancePhotoUrl(value: unknown, productId: unknown, storageOrigin: URL | undefined): URL | null {
  if (typeof value !== "string" || typeof productId !== "string" || !storageOrigin) return null;
  try {
    const url = new URL(value);
    const parts = url.pathname.split("/");
    return url.origin === storageOrigin.origin && !url.username && !url.password && !url.search && !url.hash && /^\/storage\/v1\/object\/public\/product-images\/[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{1,64}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(url.pathname) && parts[7] === productId ? url : null;
  } catch { return null; }
}

export async function auditMerchantAcceptance(options: { base: URL; merchantToken?: string; operatorToken?: string; storageOrigin?: URL; fetch?: typeof fetch }) {
  const get = options.fetch ?? fetch;
  const checks: MerchantAcceptanceCheck[] = [];
  const check = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail });
  // Never follow redirects while carrying a bearer session. Never include a
  // response body or exception text in a report: either can contain private data.
  const read = async (path: string, token?: string): Promise<unknown | null> => {
    try {
      const response = await get(new URL(path, options.base), { method: "GET", headers: token ? { authorization: `Bearer ${token}` } : {}, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
      if (!response.ok) return null;
      return await response.json();
    } catch { return null; }
  };
  const catalogue = await read("/api/vendors/catalog?shelf=full");
  check("public_catalogue_read", catalogue !== null && Array.isArray(object(catalogue).merchants), "The public catalogue must be readable; no account is created by this audit");
  const proposals = rows(object(catalogue).merchants).filter(m => m.proposalOnly === true).length;
  check("merchant_session", Boolean(options.merchantToken), "Bind MERCHANT_ACCEPTANCE_TOKEN for an existing merchant session in the execution environment; never paste it into chat");
  let counts: ReturnType<typeof evaluateMerchantAcceptance>["counts"] | null = null;
  if (options.merchantToken) {
    const merchant = await read("/api/vendors/me", options.merchantToken);
    const docs = await read("/api/onboarding/documents", options.merchantToken);
    check("merchant_read", merchant !== null, "Merchant session must read its own dashboard; HTTP failures and expired sessions fail closed");
    check("documents_read", docs !== null, "Merchant session must read its own recorded uploads");
    const vendorId = object(object(merchant).vendor).id;
    const shelf = typeof vendorId === "string" ? await read(`/api/vendors/catalog?merchant=${encodeURIComponent(vendorId)}`) : null;
    const evaluation = evaluateMerchantAcceptance(merchant, docs, shelf);
    checks.push(...evaluation.checks);
    counts = evaluation.counts;
    const products = rows(object(object(merchant).vendor).products).filter(p => p.available === true);
    const photos = products.map(p => acceptancePhotoUrl(p.imageUrl, p.id, options.storageOrigin)).filter((url): url is URL => url !== null);
    check("photo_config", Boolean(options.storageOrigin), "Bind the deployment's public NEXT_PUBLIC_SUPABASE_URL to verify its own product-images bucket");
    let served = 0;
    // One uploaded merchant photo is the pilot acceptance minimum. A logo or
    // generated illustration is never mistaken for upload evidence.
    for (const url of photos.slice(0, 10)) {
      try {
        const response = await get(url, { method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
        const reader = response.body?.getReader();
        const first = await reader?.read();
        if (response.ok && /^image\/(jpeg|png|webp)(;|$)/i.test(response.headers.get("content-type") ?? "") && first?.value?.byteLength) served++;
        await reader?.cancel();
      } catch { /* Deliberately no private URL or provider error in output. */ }
      if (served) break;
    }
    check("merchant_photo_served", served > 0, "At least one available product's uploaded photo must be served from this deployment's product-images bucket; confirm the photograph with the merchant");
  }
  check("operator_session", Boolean(options.operatorToken), "Bind MERCHANT_ACCEPTANCE_OPERATOR_TOKEN for the named operator's existing session to inspect document access");
  if (options.operatorToken) {
    const access = await read("/api/admin/document-access", options.operatorToken);
    check("operator_document_access", object(access).ready === true, "The operator's application and storage roles must agree; this read makes no role changes");
  }
  return { status: checks.every(c => c.ok) ? "CHECKS_PASSED_UAT_REQUIRED" : "BLOCKED", ok: checks.every(c => c.ok), checkedAt: new Date().toISOString(), checks, counts, publicSummary: { stores: rows(object(catalogue).merchants).length, proposals }, manualGates: ["Merchant agreement and actual prices/stock confirmed by the business", "Latest documents opened and reviewed by the named operator; uploads/link receipts alone do not establish validity", "Photo uploaded on a real handset and checked on its storefront in light and dark", "Pickup pin checked at the shop door", "Staffed preparation and physical collection/delivery with device receipts", "Separate Paystack verification, payment and payout gates excluded from this audit"] };
}
