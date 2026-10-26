import { NextResponse } from "next/server";
import { resolveIdentity } from "@/lib/auth/identity";
import { enforceShared } from "@/lib/rate-limit-store";
import {
  getMainnetCheckout, prepareMainnetCheckout, submitMainnetCheckout, getVerifiedMainnetResponse, MainnetCheckoutError,
} from "@/lib/x402-mainnet-checkout-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
const ID = /^[a-zA-Z0-9_-]{1,100}$/;
function fail(e: unknown) {
  if (e instanceof MainnetCheckoutError) return json({ error: e.message }, e.status);
  // Never forward signature, facilitator, key or wallet details from exceptions.
  return json({ error: "Payment outcome unavailable. Read the original order before trying again." }, 503);
}
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity || identity.mode !== "supabase") return json({ error: "Sign in to view this payment." }, 401);
  const bookingId = new URL(req.url).searchParams.get("bookingId") || "";
  if (!ID.test(bookingId)) return json({ error: "Invalid order reference." }, 400);
  const limited = await enforceShared(req, "checkout", identity.userId, "Too many payment checks.");
  if (limited) { limited.headers.set("Cache-Control", "private, no-store"); return limited; }
  try { return json(await getMainnetCheckout(bookingId, identity.userId)); }
  catch (e) { return fail(e); }
}
export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity || identity.mode !== "supabase") return json({ error: "Sign in to pay." }, 401);
  const origin = req.headers.get("origin");
  if (!origin || origin !== new URL(req.url).origin) return json({ error: "Original application origin required." }, 403);
  const limited = await enforceShared(req, "checkout", identity.userId, "Too many payment requests.");
  if (limited) { limited.headers.set("Cache-Control", "private, no-store"); return limited; }
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.startsWith("application/json")) return json({ error: "Expected JSON." }, 415);
  const contentLength = Number(req.headers.get("content-length") || "0");
  if (!Number.isFinite(contentLength) || contentLength > 512) return json({ error: "Request too large." }, 413);
  let body: unknown;
  try {
    const txt = await req.text();
    if (Buffer.byteLength(txt, "utf8") > 512) return json({ error: "Request too large." }, 413);
    body = JSON.parse(txt);
  } catch { return json({ error: "Invalid request." }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 1 || !Object.hasOwn(body, "bookingId"))
    return json({ error: "Only an order reference is accepted." }, 400);
  const bookingId = (body as { bookingId: unknown }).bookingId;
  if (typeof bookingId !== "string" || !ID.test(bookingId)) return json({ error: "Invalid order reference." }, 400);
  const proof = req.headers.get("payment-signature");
  if (proof && proof.length > 12000) return json({ error: "Authorization too large." }, 413);
  try {
    const result = proof
      ? await submitMainnetCheckout(bookingId, identity.userId, proof)
      : await prepareMainnetCheckout(bookingId, identity.userId, origin);
    const headers: Record<string, string> = {};
    if (!proof && result.attempt?.status === "PREPARED" && result.attempt.required)
      headers["PAYMENT-REQUIRED"] = Buffer.from(JSON.stringify(result.attempt.required)).toString("base64");
    const state = result.attempt?.status;
    if (proof && state === "PAID") {
      const settled = await getVerifiedMainnetResponse(bookingId, identity.userId);
      if (!settled) return json({ error: "Original payment receipt and booking are not yet reconciled. Do not pay again." }, 202);
      headers["PAYMENT-RESPONSE"] = Buffer.from(JSON.stringify(settled)).toString("base64");
    }
    const status = !proof && state === "PREPARED" ? 402 :
      state === "VERIFYING" || state === "SETTLING" || state === "UNKNOWN" || state === "SETTLED" ? 202 : 200;
    return json(result, status, headers);
  } catch (e) { return fail(e); }
}
