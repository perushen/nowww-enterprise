import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Prisma } from "@prisma/client";
import {syntheticLivePayment} from "../support/verified-live-payment";

const destination = new URL(process.env.DATABASE_URL || "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(destination.hostname));
assert.equal(destination.pathname, "/nowww_ci");
const { prisma } = await import("../../lib/prisma");
const { runOperationsRecovery } = await import("../../lib/operations-recovery");
after(() => prisma.$disconnect());
const rolledBack = new Error("intentional operational fixture rollback");

test("PostgreSQL operational dispatch advances an eligible job beyond 60 deferred jobs without financial writes", async () => {
  const before = await prisma.booking.count();
  await assert.rejects(prisma.$transaction(async tx => {
    const id = randomUUID();
    const user = await tx.user.create({ data: { id, name: "Synthetic operations integration fixture", email: `${id}@example.invalid`, phone: `ops-fixture-${id}` } });
    const exhausted = Array.from({ length: 60 }, () => randomUUID());
    const eligible = randomUUID();
    await tx.booking.createMany({ data: [...exhausted, eligible].map(bookingId => ({
      id: bookingId, userId: user.id, type: "GROCERY" as const, total: 10, totalCents: 1000,
      status: "PENDING" as const, paymentStatus: "PAID" as const, paymentProvider: "synthetic-test-only",
      dispatchReady: true, fulfillment: "delivery", pickup: { lat: 0, lng: 0 },
      dispatchOpenedAt: bookingId === eligible ? null : new Date(0),
    })) });
    const proof=syntheticLivePayment(eligible,1000,"PENDING");
    await tx.booking.update({where:{id:eligible},data:{paymentProvider:"stripe",stripeSessionId:proof.stripeSessionId,stripePaymentIntentId:proof.stripePaymentIntentId,aiAgentLog:proof.aiAgentLog}});
    const event=proof.paymentEvents[0];
    await tx.paymentEvent.create({data:{bookingId:eligible,provider:"stripe",providerEventId:event.providerEventId,type:event.type,status:"PROCESSED",sessionId:event.sessionId,paymentIntentId:event.paymentIntentId,amountCents:1000,currency:"zar"}});
    const globals = globalThis as unknown as { prisma?: unknown };
    const previous = globals.prisma;
    // Actual Prisma/PostgreSQL predicates and wave CAS, scoped to this fixture.
    // Driver/provider I/O is isolated; there are no actual recipients to notify.
    globals.prisma = {
      booking: {
        count: (args: Prisma.BookingCountArgs) => tx.booking.count({ ...args, where: { ...args.where, userId: user.id } }),
        findMany: (args: Prisma.BookingFindManyArgs) => tx.booking.findMany({ ...args, where: { ...args.where, userId: user.id } }),
        findUnique: tx.booking.findUnique.bind(tx.booking),
      },
      dispatchOffer: { updateMany: (args: Prisma.DispatchOfferUpdateManyArgs) => tx.dispatchOffer.updateMany({ ...args, where: { ...args.where, booking: { userId: user.id } } }), findMany: tx.dispatchOffer.findMany.bind(tx.dispatchOffer) },
      driver: { findMany: async () => [] },
      opsHeartbeat: tx.opsHeartbeat,
      $transaction: (work: (transaction: Prisma.TransactionClient) => unknown) => work(tx),
    };
    try {
      const result = await runOperationsRecovery();
      assert.deepEqual(result.errors, []);
      assert.equal(result.paymentRecoveryDeferred, 60);
      assert.equal((await tx.booking.findUniqueOrThrow({ where: { id: eligible } })).dispatchWave, 1);
      assert.equal(await tx.booking.count({ where: { id: { in: exhausted }, status: "PENDING", dispatchWave: 0, paymentStatus: "PAID", totalCents: 1000 } }), 60);
      assert.equal(await tx.bookingEvent.count({ where: { bookingId: { in: [...exhausted, eligible] }, event: { in: ["CANCELLED", "REFUND_REQUESTED", "REFUND_SUCCEEDED"] } } }), 0);
      assert.ok(await tx.opsHeartbeat.findUnique({ where: { name: "operations" } }));
    } finally { globals.prisma = previous; }
    throw rolledBack;
  }, { timeout: 30000 }), error => error === rolledBack);
  assert.equal(await prisma.booking.count(), before);
});
