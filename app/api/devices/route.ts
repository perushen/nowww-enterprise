import { isAllowedPushEndpoint } from "@/lib/push/endpoint";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { isExpoToken, webPushConfigured } from "@/lib/push/transports";
import { vapidPublicKey } from "@/lib/push/vapid";
import { enforce } from "@/lib/rate-limit";
import { ValidationError, only, readJsonObject } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Device registration for push.
 *
 * A device always belongs to the signed-in account. Re-registering the same
 * token moves it to the current account rather than leaving a stale row that
 * would send someone else's notifications to this phone.
 */

const PLATFORMS = ["WEB", "IOS", "ANDROID"] as const;
type Platform = (typeof PLATFORMS)[number];

/** What the browser needs before it can subscribe. */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  const devices = await prisma.pushDevice.findMany({
    where: { userId: identity.userId, revokedAt: null },
    orderBy: { lastSeenAt: "desc" },
    take: 20,
    // The token is a capability to notify this device; it is never sent back.
    select: { id: true, platform: true, audience: true, enabled: true, lastSeenAt: true },
  });

  return jsonOk({
    devices,
    webPush: { configured: webPushConfigured(), publicKey: vapidPublicKey() || null },
  });
}

export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
    // The web client sends publicKey and authSecret; the Expo app sends
    // audience. Anything else is a caller believing in a field this route
    // does not read.
    only(body, ["token", "platform", "audience", "publicKey", "authSecret"]);
  } catch (err) {
    if (err instanceof ValidationError) return jsonError(err.message, 400);
    throw err;
  }

  const limited = enforce(req, "devices", identity.userId);
  if (limited) return limited;

  const token = typeof body.token === "string" ? body.token.trim() : "";
  const platform = String(body.platform || "").toUpperCase() as Platform;
  const audience = typeof body.audience === "string" ? body.audience.trim().slice(0, 40) : null;

  if (!token || token.length > 1000) return jsonError("A push token or subscription endpoint is required", 400);
  if (!PLATFORMS.includes(platform)) return jsonError("Platform must be WEB, IOS or ANDROID", 400);

  // The token has to match the platform, or it will be sent down the wrong
  // transport and fail permanently on every attempt.
  if (platform === "WEB") {
    if (!isAllowedPushEndpoint(token)) return jsonError("Unsupported web push provider", 400);
  } else if (!isExpoToken(token)) {
    return jsonError("A mobile device must register an Expo push token", 400);
  }

  const publicKey = typeof body.publicKey === "string" ? body.publicKey.slice(0, 300) : null;
  const authSecret = typeof body.authSecret === "string" ? body.authSecret.slice(0, 300) : null;

  try {
    // Who had this handset before. Recorded because a phone that was one account's
    // last week and is another's today is the only device signal the platform
    // genuinely has, and referral farms run on exactly that. It is a signal for an
    // operator to weigh, never an accusation: families share phones, phones get sold.
    const previous = await prisma.pushDevice.findUnique({
      where: { token },
      select: { userId: true },
    });
    const changedHands = Boolean(previous && previous.userId !== identity.userId);

    const device = await prisma.pushDevice.upsert({
      where: { token },
      // A phone handed to a different person must not keep the old account's
      // notifications, so ownership moves with the registration.
      update: {
        userId: identity.userId, platform, audience, publicKey, authSecret,
        enabled: true, revokedAt: null, failureCount: 0, lastSeenAt: new Date(),
        ...(changedHands ? { sharedFromUserId: previous!.userId, sharedAt: new Date() } : {}),
      },
      create: {
        userId: identity.userId, platform, token, audience, publicKey, authSecret,
      },
      select: { id: true, platform: true, audience: true, enabled: true },
    });
    return jsonOk({ device });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not register this device"), 500);
  }
}

/** Unsubscribing, or signing out on a shared device. */
export async function DELETE(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  const token = new URL(req.url).searchParams.get("token")?.trim();
  if (!token) return jsonError("token is required", 400);

  // Scoped to the caller: one account cannot silence another's device.
  const result = await prisma.pushDevice.updateMany({
    where: { token, userId: identity.userId },
    data: { enabled: false, revokedAt: new Date() },
  });
  if (!result.count) return jsonError("Device not found", 404);
  return jsonOk({ ok: true });
}
