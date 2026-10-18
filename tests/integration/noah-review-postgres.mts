import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
assertIntegrationDatabaseTarget();
const { prisma } = await import("../../lib/prisma");
const { createNoahReview, findNoahReview, NOAH_REVIEW_TTL } = await import("../../lib/noah-review");

test("PostgreSQL resolves each hashed proposal in the thread JSON array without exposing its history or identity", async () => {
  const phone = `review-fixture-${randomUUID()}`;
  const drafts = Array.from({ length: 3 }, (_, index) => createNoahReview({ products: [{ id: `product-${index}`, proposalOnly: false }] })!);
  try {
    await prisma.whatsAppThread.create({ data: { phone, flowAt: new Date(), flow: {
      kind: "noah", history: ["private words must not leave the thread"], reviews: drafts.map(draft => draft.review),
    } } });
    for (const draft of drafts) {
      const found = await findNoahReview(draft.token);
      assert.deepEqual(found, draft.review);
      assert.ok(!JSON.stringify(found).includes("private words"));
      assert.ok(!JSON.stringify(found).includes(phone));
      assert.equal(await findNoahReview(draft.token, Date.now() + NOAH_REVIEW_TTL + 1), null);
    }
    assert.equal(await findNoahReview("f".repeat(64)), null);
  } finally {
    await prisma.whatsAppThread.deleteMany({ where: { phone } });
    await prisma.$disconnect();
  }
});
