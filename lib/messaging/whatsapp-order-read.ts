import type { Identity } from "@/lib/auth/identity";
import { prisma } from "@/lib/prisma";
import { isNoahOrderReadRequest, noahOrderRead } from "@/lib/noah/order-read";
import { linkedUserId } from "@/lib/messaging/whatsapp-link";

type Thread = { userId: string | null; linkedAt: Date | null } | null;
type Result = { handled: false } | { handled: true; text: string; acted: false; ownerUserId?: string };

/** A phone match is never an account identity. Only a current account-issued LINK authorizes this read. */
export async function whatsappOrderRead(input: { text: string; phone: string; thread: Thread; site: string }): Promise<Result> {
  if (!isNoahOrderReadRequest(input.text)) return { handled: false };
  const unlinked = () => ({ handled: true as const, text: `Link your signed-in NOWWW account to check your own orders: ${input.site}/whatsapp. Send the LINK code here, then ask again. A matching phone number does not grant account access.`, acted: false as const });
  const expectedOwner = linkedUserId(input.thread);
  if (!expectedOwner) return unlinked();
  try {
    const current = await prisma.whatsAppThread.findUnique({ where: { phone: input.phone }, select: { userId: true, linkedAt: true } });
    if (linkedUserId(current) !== expectedOwner) return unlinked();
    // Only the fields the existing read tools need. No contact data enters Noah's model context.
    const user = await prisma.user.findUnique({ where: { id: expectedOwner }, select: { id: true, role: true } });
    if (!user || !["USER", "ADMIN", "VENDOR", "DRIVER"].includes(user.role)) return unlinked();
    const identity: Identity = { userId: user.id, role: user.role, mode: "whatsapp", email: "", name: "", phone: "", supabaseId: null };
    const text = await noahOrderRead(input.text, identity);
    // An unlink or rebind during the read invalidates even an already-composed answer.
    const latest = await prisma.whatsAppThread.findUnique({ where: { phone: input.phone }, select: { userId: true, linkedAt: true } });
    if (linkedUserId(latest) !== expectedOwner) return unlinked();
    return { handled: true, text: text ?? "I could not check that order. Try again later.", acted: false, ownerUserId: expectedOwner };
  } catch {
    return { handled: true, text: "Order lookup is temporarily unavailable. I could not verify your order or payment status. Try again later.", acted: false };
  }
}
