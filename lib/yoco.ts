import { createHmac, timingSafeEqual } from "node:crypto";
import { hasYoco } from "@/lib/env";

/** Yoco Checkout API, not the separate Yoco REST API OAuth/webhook protocol. */
export function yocoWebhookKey(secret = process.env.YOCO_WEBHOOK_SECRET?.trim()): Buffer | null {
  if (!secret?.startsWith("whsec_")) return null;
  const encoded = secret.slice(6);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
  const key = Buffer.from(encoded, "base64");
  return key.length >= 16 && key.toString("base64").replace(/=+$/, "") === encoded.replace(/=+$/, "") ? key : null;
}

export function validYocoSignature(raw: string, headers: Headers, now = Date.now()): boolean {
  const key = yocoWebhookKey();
  const id = headers.get("webhook-id"), timestamp = headers.get("webhook-timestamp"), signature = headers.get("webhook-signature");
  if (!key || !id || !/^[A-Za-z0-9_-]{1,200}$/.test(id) || !timestamp || !/^\d{1,12}$/.test(timestamp) || !signature || signature.length > 2048) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > 180) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${raw}`).digest();
  return signature.split(/\s+/).some(part => {
    const match = /^v1,([A-Za-z0-9+/]+={0,2})$/.exec(part);
    if (!match) return false;
    const received = Buffer.from(match[1], "base64");
    return received.length === expected.length && timingSafeEqual(expected, received);
  });
}

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export const yocoId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value);
export type YocoEvent = {
  id: string; type: "payment.succeeded" | "payment.failed" | "refund.succeeded" | "refund.failed";
  payload: { id: string; amount: number; currency: string; mode: "test" | "live"; status: string; type: "payment" | "refund"; checkoutId: string; requestKey?: string };
};

/** Deliberately discards card/customer details and unrelated metadata. */
export function readYocoEvent(value: unknown): YocoEvent | null {
  const event = object(value), p = object(event.payload), metadata = object(p.metadata);
  if (typeof event.type !== "string") throw new Error("Invalid event");
  if (!["payment.succeeded", "payment.failed", "refund.succeeded", "refund.failed"].includes(event.type)) return null;
  const kind = event.type.startsWith("refund.") ? "refund" : "payment";
  if (!yocoId(event.id) || !yocoId(p.id) || !yocoId(metadata.checkoutId) || p.type !== kind ||
      !Number.isSafeInteger(p.amount) || Number(p.amount) < 0 || Number(p.amount) > 2147483647 ||
      typeof p.currency !== "string" || !/^[A-Z]{3}$/.test(p.currency) || !["test", "live"].includes(String(p.mode)) ||
      p.status !== (event.type.endsWith("succeeded") ? "succeeded" : "failed")) throw new Error("Invalid event");
  return { id: event.id, type: event.type as YocoEvent["type"], payload: {
    id: p.id, amount: p.amount as number, currency: p.currency, mode: p.mode as "test" | "live", status: p.status as string,
    type: kind, checkoutId: metadata.checkoutId,
    ...(yocoId(metadata.nowwwRequestKey) ? { requestKey: metadata.nowwwRequestKey } : {}),
  } };
}

/** Provider bodies, keys and card data never become logs or customer errors. */
export async function yocoRequest(path: string, body: Record<string, unknown>, requestKey: string): Promise<Record<string, unknown>> {
  if (!hasYoco()) throw new Error("Yoco checkout is awaiting account configuration.");
  if (!/^\/checkouts(?:\/[A-Za-z0-9_-]+\/refund)?$/.test(path) || !yocoId(requestKey)) throw new Error("Invalid Yoco operation.");
  let response: Response;
  try {
    response = await fetch(`https://payments.yoco.com/api${path}`, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${process.env.YOCO_SECRET_KEY!.trim()}`, "Content-Type": "application/json", "Idempotency-Key": requestKey },
      body: JSON.stringify(body),
    });
  } catch { throw new Error("Yoco response is uncertain. Check Orders before paying again."); }
  if (!response.ok) throw new Error("Yoco could not confirm this request. Check Orders before paying again.");
  try { return object(await response.json()); }
  catch { throw new Error("Yoco response could not be verified. Check Orders before paying again."); }
}
