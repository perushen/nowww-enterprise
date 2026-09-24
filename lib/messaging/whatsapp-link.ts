import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Linking a WhatsApp conversation to a NOWWW account.
 *
 * WHY A CODE FROM THE ACCOUNT, AND NOT A CODE TO THE NUMBER. WhatsApp proves
 * which number wrote. It does not prove who holds that number, and numbers are
 * recycled. A code sent *to* the number is passed by whoever holds it now,
 * which is exactly the recycled-number case. So the code goes the other way:
 * a customer signed in on NOWWW is shown a code, and sends it to Noah. That
 * proves the person on WhatsApp also holds the account.
 *
 * The link lasts NOWWW_WHATSAPP_LINK_DAYS (90 by default) and is then asked
 * for again, which bounds how long a number that changes hands keeps it.
 * One number per account: linking a new one unlinks the old.
 *
 * Only a hash of each code is stored, codes last ten minutes, and each is
 * deleted the moment it is used.
 */

const CODE_MINUTES = 10;
/** No 0/O, 1/I/L, 5/S or 2/Z, so a code read off a screen is typed right. */
const ALPHABET = "346789ABCDEFGHJKMNPQRTUVWXY";

export function linkDays() {
  const days = Number(process.env.NOWWW_WHATSAPP_LINK_DAYS);
  return Number.isFinite(days) && days >= 7 && days <= 365 ? days : 90;
}

const hash = (code: string) => createHash("sha256").update(code.trim().toUpperCase()).digest("hex");

function newCode() {
  const n = ALPHABET.length;
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buffer = new Uint32Array(1);
  let out = "";
  while (out.length < 6) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < limit) out += ALPHABET[buffer[0] % n];
  }
  return out;
}

/** A fresh code for a signed-in customer. Any earlier unused code stops working. */
export async function issueLinkCode(userId: string) {
  const code = newCode();
  const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000);
  await prisma.$transaction([
    prisma.whatsAppLinkCode.deleteMany({ where: { userId } }),
    prisma.whatsAppLinkCode.create({ data: { codeHash: hash(code), userId, expiresAt } }),
  ]);
  return { code, message: `LINK ${code}`, expiresAt };
}

/** Pulls a code out of "LINK 7K3M9Q", however it was spaced or cased. */
export function linkCodeIn(text: string): string | null {
  const match = /^\s*link\s*[:\-]?\s*([a-z0-9]{6})\s*$/i.exec(text);
  return match ? match[1].toUpperCase() : null;
}

/**
 * Redeem a code sent from a WhatsApp number. Returns the account's first name,
 * or null when the code is wrong, used or expired -- the same null for each,
 * so a guesser learns nothing about which.
 */
export async function redeemLinkCode(phone: string, code: string) {
  const row = await prisma.whatsAppLinkCode.findUnique({
    where: { codeHash: hash(code) },
    include: { user: { select: { id: true, name: true } } },
  });
  if (!row || row.expiresAt.getTime() <= Date.now()) return null;
  await prisma.$transaction(async (tx) => {
    // Deleted first and conditionally, so a code sent twice links once.
    const used = await tx.whatsAppLinkCode.deleteMany({ where: { codeHash: row.codeHash } });
    if (used.count !== 1) throw new Error("code already used");
    await tx.whatsAppThread.updateMany({ where: { userId: row.userId, NOT: { phone } }, data: { userId: null, linkedAt: null, flow: Prisma.DbNull, flowAt: null } });
    await tx.whatsAppThread.upsert({
      where: { phone },
      create: { phone, userId: row.userId, linkedAt: new Date() },
      update: { userId: row.userId, linkedAt: new Date() },
    });
  }).catch(() => null);
  const linked = await prisma.whatsAppThread.findUnique({ where: { phone }, select: { userId: true } });
  if (linked?.userId !== row.userId) return null;
  return { userId: row.user.id, firstName: row.user.name.split(/\s+/)[0] ?? "" };
}

/** The account a conversation acts for, or null when unlinked or the link has lapsed. */
export function linkedUserId(thread: { userId: string | null; linkedAt: Date | null } | null, now = Date.now()) {
  if (!thread?.userId || !thread.linkedAt) return null;
  return now - thread.linkedAt.getTime() < linkDays() * 86_400_000 ? thread.userId : null;
}

export async function unlinkNumber(phone: string) {
  await prisma.whatsAppThread.updateMany({ where: { phone }, data: { userId: null, linkedAt: null, flow: Prisma.DbNull, flowAt: null } });
}

export async function unlinkAccount(userId: string) {
  await prisma.whatsAppThread.updateMany({ where: { userId }, data: { userId: null, linkedAt: null, flow: Prisma.DbNull, flowAt: null } });
  await prisma.whatsAppLinkCode.deleteMany({ where: { userId } });
}

/** What the account screen shows: whether linked, and only the last digits of the number. */
export async function linkStatus(userId: string) {
  const thread = await prisma.whatsAppThread.findFirst({
    where: { userId }, orderBy: { linkedAt: "desc" }, select: { phone: true, userId: true, linkedAt: true },
  });
  const active = linkedUserId(thread) === userId;
  return {
    linked: active,
    numberEnding: active && thread ? thread.phone.slice(-3) : null,
    linkedAt: active ? thread!.linkedAt : null,
    expiresAt: active ? new Date(thread!.linkedAt!.getTime() + linkDays() * 86_400_000) : null,
  };
}
