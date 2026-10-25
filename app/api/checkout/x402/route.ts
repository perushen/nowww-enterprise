import { NextResponse } from "next/server";
import { resolveIdentity } from "@/lib/auth/identity";
import { enforceShared } from "@/lib/rate-limit-store";
import { only, readJsonObject, requireId, ValidationError } from "@/lib/validate";
import { getX402Payment, prepareX402Payment, submitX402Payment, X402PaymentError } from "@/lib/x402-payments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
function failure(error: unknown) {
  if (error instanceof X402PaymentError || error instanceof ValidationError) return json({ error: error.message }, error.status);
  // Provider errors can echo signed authorization or account details. Never relay/log them.
  return json({ error: "The original test payment could not be checked. Check Orders before taking another payment action." }, 503);
}
export async function GET(req: Request) {
  try {
    const identity = await resolveIdentity(req);
    if (!identity) return json({ error: "Unauthorized" }, 401);
    const limited = await enforceShared(req, "checkout", identity.userId, "Too many payment status checks. Retry shortly without sending another payment.");
    if (limited) { limited.headers.set("Cache-Control", "private, no-store"); return limited; }
    const bookingId = requireId({ bookingId: new URL(req.url).searchParams.get("bookingId") }, "bookingId", "bookingId");
    return json(await getX402Payment(bookingId, identity.userId));
  } catch (error) { return failure(error); }
}
export async function POST(req: Request) {
  try {
    const identity = await resolveIdentity(req);
    if (!identity) return json({ error: "Unauthorized" }, 401);
    const origin = req.headers.get("origin");
    if (origin && origin !== new URL(req.url).origin) return json({ error: "Payment requests must come from this application." }, 403);
    const length = Number(req.headers.get("content-length"));
    if (length > 2048) return json({ error: "Payment request is too large." }, 413);
    const reader = req.body?.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    if (reader) try {
      while (true) {
        const part = await reader.read(); if (part.done) break;
        size += part.value.byteLength;
        if (size > 2048) { await reader.cancel(); return json({ error: "Payment request is too large." }, 413); }
        chunks.push(part.value);
      }
    } finally { reader.releaseLock(); }
    const text = Buffer.concat(chunks).toString("utf8");
    const body = await readJsonObject(new Request(req.url, { method: "POST", body: text }));
    only(body, ["bookingId"]);
    const bookingId = requireId(body, "bookingId", "bookingId");
    const limited = await enforceShared(req, "checkout", identity.userId, "Too many payment attempts. Wait a moment and check the original status.");
    if (limited) { limited.headers.set("Cache-Control", "private, no-store"); return limited; }
    const proof = req.headers.get("payment-signature");
    if (proof && proof.length > 12_000) return json({ error: "Payment authorization is too large." }, 413);
    const result = proof ? await submitX402Payment(bookingId, identity.userId, proof) : await prepareX402Payment(bookingId, identity.userId);
    const headers: Record<string, string> = result.attempt?.status === "PREPARED" ? { "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(result.attempt.required)).toString("base64") } : {};
    return json(result, proof ? 200 : result.attempt?.status === "PREPARED" ? 402 : 200, headers);
  } catch (error) { return failure(error); }
}
