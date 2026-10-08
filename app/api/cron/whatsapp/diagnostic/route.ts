import { cronAuth } from "@/lib/cron-auth";
import { whatsAppProviderDiagnostics } from "@/lib/messaging/whatsapp-diagnostics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  const headers = { "cache-control": "no-store" };
  if (!cronAuth(request).ok) return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  return Response.json(await whatsAppProviderDiagnostics(), { headers });
}
