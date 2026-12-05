import { recoverWhatsAppReceipts } from "@/lib/messaging/whatsapp-receipts";
import { cronAuth } from "@/lib/cron-auth";
import { flushWhatsAppInbox } from "@/lib/messaging/whatsapp-queue";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

export async function GET(request: Request) {
  const auth = cronAuth(request);
  if (!auth.ok) return Response.json({ error: "Unauthorized", cronAuth: auth.diagnostic }, { status: 401 });
  await recoverWhatsAppReceipts();
  const result = await flushWhatsAppInbox();
  // A fast-path reply does not prove that a scheduler can recover lost work.
  if (result.configured) await prisma.opsHeartbeat.upsert({
    where: { name: "whatsapp-recovery" },
    create: { name: "whatsapp-recovery", ranAt: new Date(), detail: result },
    update: { ranAt: new Date(), detail: result },
  });
  return Response.json(result);
}
