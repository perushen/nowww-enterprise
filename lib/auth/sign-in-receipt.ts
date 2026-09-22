import { prisma } from "@/lib/prisma";

/**
 * Proof that a person has actually signed in by email on this deployment.
 *
 * Supabase's built-in email service is rate limited to a handful of messages
 * an hour and is documented as unsuitable for production. A deployment that
 * has never sent a real one looks identical to a working one from here: the
 * sign-in form accepts the address, Supabase accepts the request, and the
 * message is simply never delivered. Nobody finds out until the people you
 * onboarded cannot get in.
 *
 * So this records the only event that proves the whole path -- template,
 * SMTP, redirect allow-list, token type and all -- which is somebody opening
 * a link that reached their inbox and landing in a session. Accepting the
 * send request proves nothing; completing the round trip proves everything.
 *
 * What is kept is that it happened and when. No address, no token, no user
 * id: this answers "does email work here", not "who signed in", and the
 * second question is answered by the audit log where it belongs.
 *
 * A failure here must never fail a sign-in. Somebody holding a valid link is
 * owed their session far more than we are owed the evidence.
 */
const NAME = "auth:email";

export async function recordEmailSignIn() {
  try {
    await prisma.opsHeartbeat.upsert({
      where: { name: NAME },
      create: { name: NAME, ranAt: new Date(), detail: { proved: "round-trip" } },
      update: { ranAt: new Date(), detail: { proved: "round-trip" } },
    });
  } catch {
    /* Deliberately silent: see above. */
  }
}

/** When an email sign-in last completed, or null if one never has. */
export async function lastEmailSignInAt(): Promise<Date | null> {
  try {
    const row = await prisma.opsHeartbeat.findUnique({ where: { name: NAME } });
    return row?.ranAt ?? null;
  } catch {
    return null;
  }
}
