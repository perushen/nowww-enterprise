import { prisma } from "@/lib/prisma";

/**
 * Proof that a provider can reach this deployment.
 *
 * Recorded only after the signature has been verified, so it cannot be forged
 * by anyone who can guess the URL -- the signature is the whole point of the
 * evidence. What is kept is the provider, when, and the event's own name; no
 * part of the payload, which carries customer data.
 *
 * A failure here must never fail a webhook. The provider would retry a
 * delivery it has already been told about, and a lost receipt is worth far
 * less than a duplicated payment event.
 */
export async function recordWebhookReceipt(provider: string, event: string) {
  try {
    const name = `webhook:${provider}`;
    await prisma.opsHeartbeat.upsert({
      where: { name },
      create: { name, ranAt: new Date(), detail: { lastEvent: event } },
      update: { ranAt: new Date(), detail: { lastEvent: event } },
    });
  } catch {
    /* Deliberately silent: see above. */
  }
}

/** When this provider last reached us, or null if it never has. */
export async function lastWebhookAt(provider: string): Promise<Date | null> {
  try {
    const row = await prisma.opsHeartbeat.findUnique({ where: { name: `webhook:${provider}` } });
    return row?.ranAt ?? null;
  } catch {
    return null;
  }
}
