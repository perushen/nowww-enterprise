import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { safeCheckoutUrl } from "@/lib/checkout-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * A capability grants only access to its existing provider checkout, never
 * account data, receipt status or another order. No session creation on GET.
 * Yoco explicitly requires a real document; a 302 preserves WhatsApp's referrer.
 */
export async function GET(request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return new Response("Checkout unavailable. Open Orders.", { status: 404 });
  const attempt = await prisma.yocoAttempt.findUnique({ where: { linkToken: token }, include: { booking: true } });
  if (!attempt?.checkoutUrl || attempt.returnOrigin !== new URL(request.url).origin || attempt.booking.paymentProvider !== "yoco" ||
      ["PAID", "REFUNDED"].includes(attempt.booking.paymentStatus) || ["CANCELLED", "COMPLETED"].includes(attempt.booking.status) || ["PAID", "REFUNDED"].includes(attempt.status)) {
    return new Response("Checkout unavailable. Open Orders before paying again.", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const destination = safeCheckoutUrl(attempt.checkoutUrl, "yoco");
  // The provider destination must remain hosted at Yoco, never a second
  // forwarding document even if a corrupted stored URL passes the client rule.
  if (new URL(destination).hostname !== "c.yoco.com") return new Response("Checkout unavailable.", { status: 404 });
  const nonce = randomBytes(16).toString("base64"), literal = JSON.stringify(destination).replace(/</g, "\\u003c");
  const href = destination.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin"><title>Secure checkout</title></head><body><p>Taking you to secure checkout.</p><a href="${href}" referrerpolicy="strict-origin-when-cross-origin">Continue to secure checkout</a><script nonce="${nonce}">window.location.replace(${literal});</script></body></html>`, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'` },
  });
}
