import { createHmac, timingSafeEqual } from "node:crypto";
import { paystackMode } from "@/lib/env";

export class PaystackError extends Error {
  constructor(public status: number) { super(status === 404 ? "Paystack transaction not found" : "Payment service unavailable. Try again shortly."); }
}
export type PaystackTransaction = {
  id: number | string; reference: string; status: string; amount: number;
  currency: string; domain: string; metadata: { bookingId?: string; userId?: string } | string | null;
  customer?: { email?: string };
};
export type PaystackRefund = {
  id: number | string; status: string; amount: number; currency: string; domain: string;
  transaction: number | string | { id: number | string; reference?: string };
};
export async function paystackRequest<T>(path: string, body?: object): Promise<T> {
  if (paystackMode() === "unset") throw new Error("Paystack is not activated for checkout.");
  const response = await fetch(`https://api.paystack.co${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY!.trim()}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000), cache: "no-store", redirect: "error",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.status !== true || !result.data) throw new PaystackError(response.status);
  return result.data as T;
}
export function validPaystackSignature(payload: string, signature: string | null) {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret || !signature || !/^[a-f0-9]{128}$/i.test(signature)) return false;
  const expected = createHmac("sha512", secret).update(payload).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
export function paystackCheckoutUrl(value: unknown): string {
  if (typeof value !== "string") throw new Error("Payment service did not return a checkout address.");
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== "checkout.paystack.com" || url.username || url.password || url.port) throw new Error("Unexpected payment checkout address.");
  return url.href;
}
export function verifyPaystackTransaction(reference: string) {
  return paystackRequest<PaystackTransaction>(`/transaction/verify/${encodeURIComponent(reference)}`);
}
