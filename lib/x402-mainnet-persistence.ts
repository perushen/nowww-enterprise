import "server-only";
import { prisma } from "@/lib/prisma";
import { authorizeMainnetTransition, type MainnetState, type MainnetTransition } from "@/lib/x402-mainnet-lifecycle";

/**
 * Transactional recording only. Does not invoke a facilitator, send payment
 * instructions, initiate ledger posting or enable production checkout.
 * Evidence fields are written only by the separately reviewed verifier.
 */
export async function recordMainnetLifecycleEvent(input: {
  intentId: string;
  eventKey: string;
  expectedState: MainnetState;
  nextState: MainnetState;
  source: MainnetTransition["source"];
  confirmedReceipt: boolean;
  actor: string;
  evidence?: Record<string, string | number | boolean | null>;
}) {
  if (!/^[a-zA-Z0-9:_-]{8,160}$/.test(input.eventKey) ||
      !/^[a-zA-Z0-9:_-]{2,120}$/.test(input.actor) ||
      !authorizeMainnetTransition({
        previous: input.expectedState,
        next: input.nextState,
        source: input.source,
        confirmedReceipt: input.confirmedReceipt,
      })) throw new Error("Payment transition is not authorized.");
  // Settlement and accounting state changes require a separate validated
  // receipt-and-ledger writer. Prevent this general-purpose method from being
  // used as a shortcut to PAID or SETTLED.
  if (input.nextState === "SETTLED" || input.nextState === "PAID") throw new Error("Settlement requires an audited receipt-and-ledger transaction.");
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "X402MainnetIntent" WHERE "id" = ${input.intentId} FOR UPDATE`;
    const intent = await tx.x402MainnetIntent.findUnique({ where: { id: input.intentId } });
    if (!intent || intent.status !== input.expectedState) throw new Error("Original payment state changed. Reconcile before continuing.");
    const prior = await tx.x402MainnetEvent.findUnique({ where: { eventKey: input.eventKey } });
    if (prior) throw new Error("Event was already recorded. Read the original payment.");
    await tx.x402MainnetIntent.update({ where: { id: intent.id }, data: { status: input.nextState } });
    return tx.x402MainnetEvent.create({
      data: {
        intentId: intent.id, eventKey: input.eventKey,
        fromState: input.expectedState, toState: input.nextState,
        actor: input.actor,
        ...(input.evidence ? { evidence: input.evidence } : {}),
      },
    });
  }, { maxWait: 10_000, timeout: 15_000 });
}
