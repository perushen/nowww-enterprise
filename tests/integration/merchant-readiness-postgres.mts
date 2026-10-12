import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { evaluateMerchantAcceptance } from "../../lib/merchant-readiness";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Only loopback disposable PostgreSQL is allowed");
assert.equal(database.pathname, "/nowww_ci", "Integration database must be named nowww_ci");
const { prisma } = await import("../../lib/prisma");
after(() => prisma.$disconnect());
const rollback = new Error("intentional merchant acceptance fixture rollback");

test("PostgreSQL merchant acceptance observes committed-field shapes and every fixture rolls back", async () => {
  const before = await prisma.vendor.count();
  await assert.rejects(prisma.$transaction(async tx => {
    const id = randomUUID();
    const user = await tx.user.create({ data: { id, email: `${id}@example.invalid`, phone: `acceptance-${id}`, name: "Synthetic acceptance merchant — not a participant", role: "VENDOR", address: { address: "Synthetic pickup for isolated integration only", lat: -30, lng: 31 } } });
    const vendor = await tx.vendor.create({ data: { userId: user.id, businessName: "Synthetic merchant — not for sale", services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: true, pickupVerified: false } });
    await tx.product.create({ data: { vendorId: vendor.id, name: "Synthetic visible fixture product", price: 10, category: "grocery", aisle: "Pantry", priceConfirmed: false, available: true } });
    for (const kind of ["cipc", "id", "bank"]) await tx.onboardingDocument.create({ data: { userId: user.id, kind, storagePath: `${id}/${kind}/${randomUUID()}.pdf`, contentType: "application/pdf", sizeBytes: 1 } });

    async function read() {
      const store = await tx.vendor.findUniqueOrThrow({ where: { id: vendor.id }, include: { user: { select: { address: true } }, products: true } });
      const documents = await tx.onboardingDocument.findMany({ where: { userId: user.id } });
      const available = store.products.filter(p => p.available);
      return evaluateMerchantAcceptance({ onboarded: true, vendor: store }, { checklist: documents.map(d => ({ id: d.kind, required: true, uploaded: true, uploadedAt: d.uploadedAt.toISOString(), linkIssuedAt: d.reviewedAt?.toISOString() ?? null })) }, { merchants: [{ id: store.id, proposalOnly: store.proposalOnly, productCount: available.length, products: available }] });
    }
    const first = await read();
    assert.deepEqual(first.checks.filter(c => !c.ok).map(c => c.id), ["agreement_activation", "pickup_verified", "document_links_issued", "catalogue", "public_storefront", "catalogue_matches"]);
    assert.equal(first.counts.uploaded, 3, "A recorded upload must not be mistaken for an operator review");

    // Local fixture state only. This neither runs a production go-live action
    // nor certifies that any document object exists in real Supabase storage.
    await tx.vendor.update({ where: { id: vendor.id }, data: { proposalOnly: false, pickupVerified: true } });
    await tx.product.updateMany({ where: { vendorId: vendor.id }, data: { priceConfirmed: true } });
    await tx.onboardingDocument.updateMany({ where: { userId: user.id }, data: { reviewedAt: new Date(Date.now() + 1000) } });
    const checked = await read();
    assert.ok(checked.checks.every(c => c.ok));
    assert.equal(await tx.vendor.count(), before + 1);
    throw rollback;
  }, { timeout: 30000 }), error => error === rollback);
  assert.equal(await prisma.vendor.count(), before, "Acceptance fixtures must not survive the transaction");
});
