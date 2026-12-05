import { publicWhatsAppNumber } from "@/lib/messaging/whatsapp-business-number";
import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";
import { issueLinkCode, linkStatus, unlinkAccount } from "@/lib/messaging/whatsapp-link";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/whatsapp/link";

/**
 * Linking the signed-in account to WhatsApp, so Noah can act for it there.
 *
 * The code is shown here, to the signed-in person, and sent by them to Noah.
 * That direction is the point: see lib/messaging/whatsapp-link.ts.
 */

/** Whether this account is linked, and only the last digits of the number. */
const _get = async (req: Request) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to link WhatsApp.", 401);
  return jsonOk(await linkStatus(identity.userId));
};

/** A fresh ten-minute code, and a WhatsApp link that opens a chat with it typed in. */
const _post = async (req: Request) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to link WhatsApp.", 401);
  const limited = await enforceShared(req, "auth", identity.userId);
  if (limited) return limited;
  // The business number is public -- it is the number customers message.
  const business = await publicWhatsAppNumber();
  if (!business) return jsonError("WhatsApp linking is temporarily unavailable. Try again later.", 503);
  const issued = await issueLinkCode(identity.userId);
  return jsonOk({
    message: issued.message,
    expiresAt: issued.expiresAt,
    whatsappUrl: `https://wa.me/${business}?text=${encodeURIComponent(issued.message)}`,
  });
};

/** Stop WhatsApp acting for this account. */
const _delete = async (req: Request) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to unlink WhatsApp.", 401);
  await unlinkAccount(identity.userId);
  return jsonOk(await linkStatus(identity.userId));
};

export const GET = observed(ROUTE, _get);
export const POST = observed(ROUTE, _post);
export const DELETE = observed(ROUTE, _delete);
