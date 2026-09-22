import { prisma } from "@/lib/prisma";
import type { Identity } from "@/lib/auth/identity";

/**
 * Who is on the other end of a WhatsApp thread.
 *
 * THE PROBLEM. WhatsApp proves which number sent a message. It does not prove
 * who holds that number. Numbers are recycled constantly in South Africa, so a
 * new owner of a recycled number would inherit the account it once matched --
 * their orders, their addresses, their reward credit -- by doing nothing at
 * all. A matched number is a strong hint and it is not a sign-in.
 *
 * THE RULE, and it is deliberately narrow:
 *
 *   A matched number reads. It never writes, and it never spends.
 *
 * So Noah on WhatsApp can say what an order is doing and what a shop sells,
 * because a recycled number learning that a parcel is out for delivery is a
 * small harm and refusing it makes the channel useless. Placing an order,
 * paying, applying reward credit or opening a case in somebody's name needs a
 * code delivered to that number first -- which is what the OTP rail is for,
 * and which a recycled number's holder can pass, because the code goes to the
 * number they now hold and the account it is attached to is theirs to claim.
 *
 * That is why this returns a role rather than an identity: the tool registry
 * already refuses what a role may not do, and the confirmation gate already
 * refuses anything consequential without an explicit yes. This adds the third
 * question -- has this number proved itself recently -- and nothing else.
 */

/** How long a verified WhatsApp thread stays verified. */
export const WHATSAPP_SESSION_MINUTES = 60;

export type WhatsAppCaller = {
  /** The user this number matches, if any. Null for a number nobody has. */
  identity: Identity | null;
  /** True when a code was confirmed on this number recently. */
  verified: boolean;
  /**
   * What the caller may do right now. A matched-but-unverified number is
   * deliberately given the identity for reading and `verified: false`, so a
   * caller cannot accidentally treat "we know who this is" as "they proved it".
   */
  mayAct: boolean;
};

export async function callerForNumber(waNumber: string): Promise<WhatsAppCaller> {
  // The platform stores +27..., WhatsApp reports 27....
  const digits = waNumber.replace(/[^\d]/g, "");
  const candidates = [`+${digits}`, digits.startsWith("27") ? `0${digits.slice(2)}` : `+${digits}`];

  const user = await prisma.user.findFirst({
    where: { phone: { in: candidates } },
    select: { id: true, role: true, phone: true, email: true, name: true, supabaseId: true },
  });
  if (!user) return { identity: null, verified: false, mayAct: false };

  const since = new Date(Date.now() - WHATSAPP_SESSION_MINUTES * 60_000);
  const proof = await prisma.opsHeartbeat.findUnique({
    where: { name: `wa-verified:${digits}` },
    select: { ranAt: true, detail: true },
  });
  const proofUserId = (proof?.detail as { userId?: string } | null)?.userId;
  // The proof has to be for THIS account, not merely recent. Otherwise a
  // number that verified against one account keeps its verification after the
  // account it matches changes.
  const verified = Boolean(proof && proof.ranAt >= since && proofUserId === user.id);

  return {
    identity: {
      userId: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role as Identity["role"],
      // A WhatsApp thread is not a Supabase session and is not the local
      // demo path either. Saying "supabase" would claim a sign-in that never
      // happened; saying "demo" would file it under the development header
      // path, which is fenced by isLocalDemoAllowed().
      mode: "whatsapp",
      supabaseId: user.supabaseId,
    },
    verified,
    mayAct: verified,
  };
}

/** Record that a code was confirmed on this number, for this account. */
export async function markNumberVerified(waNumber: string, userId: string) {
  const digits = waNumber.replace(/[^\d]/g, "");
  const name = `wa-verified:${digits}`;
  await prisma.opsHeartbeat.upsert({
    where: { name },
    create: { name, ranAt: new Date(), detail: { userId } },
    update: { ranAt: new Date(), detail: { userId } },
  });
}
