import type { Prisma } from "@prisma/client";
import { DEMO_MERCHANT_RANGES, DEMO_RANGE_NOTICE, assertDemoCatalogueTarget } from "./demo-merchant-catalogues";

/** Caller owns the serializable transaction. Never touches orders or payments. */
export async function syncDemoCatalogues(tx: Prisma.TransactionClient, mode: "apply" | "withdraw") {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(17917201)::text AS "catalogueLock"`;
  const output: Array<{ vendorId: string; created: number; updated: number; withdrawn: number }> = [];
  // Validate BOTH targets before making any write.
  const targets = [];
  for (const range of DEMO_MERCHANT_RANGES) {
    await tx.$queryRaw`SELECT "id" FROM "Vendor" WHERE "id" = ${range.vendorId} FOR UPDATE`;
    const vendor = await tx.vendor.findUnique({ where: { id: range.vendorId }, select: { userId: true, proposalOnly: true } });
    const products = await tx.product.findMany({ where: { OR: [{ vendorId: range.vendorId }, { id: { in: range.items.map(p => p.id) } }] } });
    assertDemoCatalogueTarget(range, vendor, products);
    const user = await tx.user.findUnique({ where: { id: range.userId }, select: { role: true } });
    if (user && user.role !== "VENDOR") throw Error("Refusing to change an existing non-merchant identity.");
    targets.push({ range, products });
  }
  for (const { range, products } of targets) {
    const ids = range.items.map(p => p.id);
    if (mode === "withdraw") {
      const result = await tx.product.updateMany({ where: { vendorId: range.vendorId, id: { in: ids }, available: true, priceConfirmed: false }, data: { available: false } });
      output.push({ vendorId: range.vendorId, created: 0, updated: 0, withdrawn: result.count });
      continue;
    }
    await tx.user.upsert({ where: { id: range.userId }, update: {}, create: {
      id: range.userId, role: "VENDOR", name: range.name, email: range.email, phone: range.phone,
      address: { address: `${range.name} — branch not selected` },
    } });
    await tx.vendor.upsert({ where: { id: range.vendorId }, update: {}, create: {
      id: range.vendorId, userId: range.userId, businessName: range.name, services: ["GROCERY", "DELIVERY"],
      approvalStatus: "APPROVED", approvalNote: "Proposal listing only; not authorised to trade.",
      proposalOnly: true, proposalNote: `${DEMO_RANGE_NOTICE} Nagiah's is a proposed counter route, not a verified branch relationship. Ordering unavailable.`, pickupVerified: false,
    } });
    const existing = new Map(products.map(p => [p.id, p]));
    const desired = range.items.map(p => ({
      id: p.id, vendorId: range.vendorId, name: p.name, price: p.price, category: "grocery",
      available: true, priceConfirmed: false,
      description: p.description ?? DEMO_RANGE_NOTICE, imageUrl: null, aisle: p.aisle, servedHot: Boolean(p.hot),
    }));
    const absent = desired.filter(p => !existing.has(p.id));
    const created = absent.length ? (await tx.product.createMany({ data: absent })).count : 0;
    let updated = 0;
    for (const p of desired.filter(p => existing.has(p.id))) {
      const old = existing.get(p.id)!;
      if (["name", "price", "category", "available", "priceConfirmed", "description", "imageUrl", "aisle", "servedHot"].some(key => old[key as keyof typeof old] !== p[key as keyof typeof p])) {
        const { id, ...data } = p;
        await tx.product.update({ where: { id }, data });
        updated++;
      }
    }
    // FreshStop's published hot menu and unrelated records survive untouched.
    const prefix = range.vendorId === "vendor_foodlovers_proposal" ? "fl_" : "fs_demo_";
    const withdrawn = await tx.product.updateMany({ where: { vendorId: range.vendorId, id: { startsWith: prefix, notIn: ids }, available: true, priceConfirmed: false }, data: { available: false } });
    output.push({ vendorId: range.vendorId, created, updated, withdrawn: withdrawn.count });
  }
  return output;
}
