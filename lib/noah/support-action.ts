import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Identity } from "@/lib/auth/identity";
import { asObject, rejectUnknown } from "@/lib/agent/contract";
import { AGENT_TOOLS } from "@/lib/agent/tools";
import { mayRaiseAgainst } from "@/lib/support";
import type { NoahSupportDraft } from "./support-action-contract";

export class NoahActionError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

type SupportArgs = { category: string; subject: string; body: string; bookingId?: string };
type SignedAction = { version: 1; purpose: "noah-support"; owner: string; operationId: string; expiresAt: number; args: SupportArgs };

function key() {
  const value = process.env.NOAH_QUOTE_SECRET;
  if (!value || value.length < 32) throw new NoahActionError("Secure action review is not configured. Use Support instead.", 503);
  return value;
}
function authorised(identity: Identity | null): asserts identity is Identity {
  if (!identity) throw new NoahActionError("Sign in to prepare a support report.", 401);
  if (!AGENT_TOOLS.open_support_case.allowedRoles.includes(identity.role)) throw new NoahActionError("This account cannot open a customer support report.", 403);
}

/** Only deliberate, current-turn requests produce a draft. Never execute prose. */
export function supportRequest(message: string): SupportArgs | null {
  const match = /^(?:please\s+)?(?:open|create|raise|prepare|file|submit)\s+(?:a\s+)?(?:support\s+(?:case|report|ticket)|complaint)\s*(?::|for|about)?\s*(.*)$/i.exec(message.trim())
    ?? /^(?:please\s+)?report\s+(?:a\s+)?problem\s*(?::|about)?\s*(.*)$/i.exec(message.trim());
  if (!match) return null;
  const detail = match[1].trim();
  const booking = /\b(?:order|booking)(?:\s+reference\s+|\s+#)([a-z0-9][a-z0-9_-]{0,99})(?=\s|[.,!?]|$)/i.exec(detail);
  const category = /\brefund\b/i.test(detail) ? "REFUND" : /\b(?:payment|charged|charge|paid)\b/i.test(detail) ? "PAYMENT_ISSUE" : /\b(?:delivery|parcel)\b/i.test(detail) ? "DELIVERY_ISSUE" : /\b(?:merchant|store|shop)\b/i.test(detail) ? "MERCHANT_ISSUE" : "OTHER";
  return { category, subject: detail.slice(0, 160), body: detail, ...(booking ? { bookingId: booking[1] } : {}) };
}

export async function prepareSupportAction(raw: unknown, identity: Identity | null): Promise<NoahSupportDraft> {
  authorised(identity);
  let args: SupportArgs;
  try { args = AGENT_TOOLS.open_support_case.parse(raw) as SupportArgs; }
  catch (error) { throw new NoahActionError(error instanceof Error ? error.message : "Check the support report."); }
  if (args.subject.length < 3) throw new NoahActionError("Add a short summary of the problem.");
  if (args.bookingId && !/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(args.bookingId)) throw new NoahActionError("Check the order reference.");
  if (args.bookingId && !await mayRaiseAgainst(identity.userId, identity.role, args.bookingId)) throw new NoahActionError("Order not found", 404);
  const operationId = "noah_support_" + createHash("sha256").update(identity.userId + ":" + randomUUID()).digest("hex");
  const expiresAt = Date.now() + 10 * 60_000;
  const action: SignedAction = { version: 1, purpose: "noah-support", owner: identity.userId, operationId, expiresAt, args };
  const payload = Buffer.from(JSON.stringify(action)).toString("base64url");
  const signature = createHmac("sha256", key()).update("noah-support-v1:" + payload).digest("base64url");
  return { kind: "support", ownerId: identity.userId, operationId, expiresAt, token: payload + "." + signature, ...args };
}

export function verifySupportAction(token: unknown, identity: Identity | null): SignedAction {
  authorised(identity);
  if (typeof token !== "string" || token.length > 32_000) throw new NoahActionError("Invalid support review.");
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) throw new NoahActionError("Invalid support review.");
  const expected = createHmac("sha256", key()).update("noah-support-v1:" + payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new NoahActionError("Invalid support review.");
  let action: SignedAction;
  try { action = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SignedAction; }
  catch { throw new NoahActionError("Invalid support review."); }
  if (action.version !== 1 || action.purpose !== "noah-support" || action.owner !== identity.userId || !/^noah_support_[a-f0-9]{64}$/.test(action.operationId)) throw new NoahActionError("This support review is not available for this account.", 403);
  if (!Number.isSafeInteger(action.expiresAt) || action.expiresAt <= Date.now()) throw new NoahActionError("This support review expired. Check whether it was submitted before preparing a new one.", 409);
  // Verify exact tool arguments again, not just the HMAC envelope.
  action.args = AGENT_TOOLS.open_support_case.parse(action.args) as SupportArgs;
  return action;
}

/** Small bounded action bodies, including chunked requests. */
export async function readSupportActionBody(req: Request): Promise<Record<string, unknown>> {
  if (Number(req.headers.get("content-length")) > 65_536) throw new NoahActionError("This support request is too large.", 413);
  const reader = req.body?.getReader();
  if (!reader) throw new NoahActionError("Send a JSON object.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65_536) { await reader.cancel(); throw new NoahActionError("This support request is too large.", 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return asObject(JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(bytes))); }
  catch { throw new NoahActionError("Send a JSON object."); }
}

export function checkActionFields(body: Record<string, unknown>, fields: string[]) {
  try { rejectUnknown(body, fields); }
  catch { throw new NoahActionError("Unsupported action field."); }
}
