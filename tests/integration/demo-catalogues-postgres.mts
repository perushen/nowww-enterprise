import assert from "node:assert/strict";
import { after, test } from "node:test";
import { syncDemoCatalogues } from "../../scripts/sync-demo-catalogues";
import { DEMO_MERCHANT_RANGES } from "../../scripts/demo-merchant-catalogues";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Only a local disposable database is allowed");
assert.equal(database.pathname, "/nowww_ci", "Integration database must be named nowww_ci");
const { prisma } = await import("../../lib/prisma");
after(() => prisma.$disconnect());
const rollback = new Error("intentional fixture rollback");

test("real PostgreSQL sync is idempotent, preserves published menu and withdraws only demo rows", async () => {
  const before = await prisma.product.count();
  await assert.rejects(prisma.$transaction(async tx => {
    const result = await syncDemoCatalogues(tx, "apply");
    assert.deepEqual(result.map(r => r.created), [279, 110]);
    assert.equal(await tx.product.count(), before + 389);
    await tx.product.create({ data: { id: "fs_g2g_integration_preserved", vendorId: "vendor_freshstop_umkomaas", name: "Published full chicken", price: 149.99, category: "grocery", priceConfirmed: false, servedHot: true } });
    const again = await syncDemoCatalogues(tx, "apply");
    assert.ok(again.every(r => r.created === 0 && r.updated === 0 && r.withdrawn === 0));
    const sample = await tx.product.findUniqueOrThrow({ where: { id: DEMO_MERCHANT_RANGES[0].items[0].id } });
    assert.equal(sample.priceConfirmed, false);
    assert.match(sample.description!, /Demonstration selection/);
    const withdrawn = await syncDemoCatalogues(tx, "withdraw");
    assert.deepEqual(withdrawn.map(r => r.withdrawn), [279, 110]);
    assert.equal((await tx.product.findUniqueOrThrow({ where: { id: "fs_g2g_integration_preserved" } })).available, true);
    throw rollback;
  }, { isolationLevel: "Serializable", timeout: 60000 }), e => e === rollback);
  assert.equal(await prisma.product.count(), before);
});

test("confirmed price on either target rolls back the complete two-store update", async () => {
  await assert.rejects(prisma.$transaction(async tx => {
    await syncDemoCatalogues(tx, "apply");
    await tx.product.update({ where: { id: DEMO_MERCHANT_RANGES[1].items[0].id }, data: { priceConfirmed: true } });
    await assert.rejects(syncDemoCatalogues(tx, "apply"), /confirmed/);
    throw rollback;
  }, { isolationLevel: "Serializable", timeout: 60000 }), e => e === rollback);
});
