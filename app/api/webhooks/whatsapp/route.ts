import { after, NextResponse } from "next/server";
import { observed } from "@/lib/observed-route";
import { verificationChallenge } from "@/lib/messaging/whatsapp-inbound";
import { acceptWhatsAppWebhook } from "@/lib/messaging/whatsapp-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;
const ROUTE = "/api/webhooks/whatsapp";

export const GET = observed(ROUTE, async (request: Request) => {
  const challenge = verificationChallenge(new URL(request.url).searchParams);
  if (!challenge) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(challenge, {
    status: 200, headers: { "content-type": "text/plain", "cache-control": "no-store" },
  });
});

export const POST = observed(ROUTE, (request: Request, _context: unknown, requestId: string) =>
  acceptWhatsAppWebhook(request, requestId, (work) => after(work)));
