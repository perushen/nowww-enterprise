import { isAllowedPushEndpoint } from "@/lib/push/endpoint";
import { endpointFingerprint, vapidConfigured, vapidPublicKey, vapidToken } from "@/lib/push/vapid";

/**
 * The two ways a device can be reached, behind one shape.
 *
 * Every send returns the same verdict so the queue can treat a dead token and a
 * temporary outage differently: one should retire the device, the other should
 * be retried.
 */

 type SendVerdict = {
  ok: boolean;
  /** True when the device itself is gone: unsubscribed, uninstalled, expired. */
  deviceGone: boolean;
  /** True when the failure looks temporary and is worth another attempt. */
  retryable: boolean;
  detail?: string;
};

const TIMEOUT_MS = 10_000;

const sent = (): SendVerdict => ({ ok: true, deviceGone: false, retryable: false });
const gone = (detail: string): SendVerdict => ({ ok: false, deviceGone: true, retryable: false, detail });
const retry = (detail: string): SendVerdict => ({ ok: false, deviceGone: false, retryable: true, detail });
const permanent = (detail: string): SendVerdict => ({ ok: false, deviceGone: false, retryable: false, detail });

export function webPushConfigured() {
  return vapidConfigured();
}

/**
 * Wake a browser's service worker.
 *
 * No payload is sent — see lib/push/vapid.ts. The worker fetches the content
 * over the session it already holds.
 */
export async function sendWebPush(endpoint: string, expiresAt?: Date): Promise<SendVerdict> {
  if (!isAllowedPushEndpoint(endpoint)) return permanent("Unsupported web push provider");
  if (!vapidConfigured()) return permanent("Web push is not configured");
  const ttl = remainingTtl(120, expiresAt);
  if (ttl === null) return permanent("Job offer expired");

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        TTL: String(ttl),
        Urgency: "high",
        Authorization: `vapid t=${vapidToken(endpoint)}, k=${vapidPublicKey()}`,
        "Content-Length": "0",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    return retry(e instanceof Error ? e.message : "Push service unreachable");
  }

  if (response.ok || response.status === 201 || response.status === 202) return sent();
  // The push service is telling us this subscription no longer exists.
  if (response.status === 404 || response.status === 410) {
    return gone(`Subscription ${endpointFingerprint(endpoint)} is gone (${response.status})`);
  }
  if (response.status === 429 || response.status >= 500) {
    return retry(`Push service returned ${response.status}`);
  }
  return permanent(`Push service rejected the request (${response.status})`);
}

type ExpoTicket = {
  status?: string;
  message?: string;
  details?: { error?: string };
};

/** Tokens Expo hands out look like ExponentPushToken[...] or ExpoPushToken[...]. */
export function isExpoToken(token: string) {
  return /^Expo(nent)?PushToken\[[^\]]+\]$/.test(token);
}

/**
 * How long a notification is worth delivering, and on which Android channel.
 *
 * A job offer that arrives after it lapsed is worse than none at all, so it dies
 * after two minutes. A message is the opposite: someone is standing at a door
 * waiting for an answer, and a phone that was in a tunnel for three minutes must
 * still get it. One TTL for both was wrong for one of them.
 *
 * The channel matters because Android groups and prioritises by channel, and a
 * message buzzing like a dispatch alert trains people to ignore dispatch alerts.
 */
export function pushPolicyFor(type: string): { ttl: number; channelId: string } {
  if (type === "CHAT_MESSAGE") return { ttl: 3600, channelId: "messages" };
  if (type === "JOB_REQUEST" || type === "JOB_OFFER") return { ttl: 120, channelId: "offers" };
  // Everything else is an order update: worth an hour, not worth a dispatch buzz.
  return { ttl: 3600, channelId: "updates" };
}

/** A retry cannot give an offer a fresh lifetime at the push provider. */
function remainingTtl(defaultTtl: number, expiresAt?: Date): number | null {
  if (!expiresAt) return defaultTtl;
  const remaining = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  return Number.isFinite(remaining) && remaining > 0 ? Math.min(defaultTtl, remaining) : null;
}

/**
 * Send to an Expo device.
 *
 * Unlike web push this carries a fixed, generic title and body for the OS.
 * Content is retrieved by the authenticated app, never sent to the provider.
 */
export async function sendExpoPush(token: string, message: {
  title: string;
  body: string;
  type?: string;
  data?: Record<string, unknown>;
  expiresAt?: Date;
}): Promise<SendVerdict> {
  const policy = pushPolicyFor(message.type ?? "");
  if (!isExpoToken(token)) return permanent("Not an Expo push token");
  const ttl = remainingTtl(policy.ttl, message.expiresAt);
  if (ttl === null) return permanent("Job offer expired");

  // The provider and lock screen must never receive OTPs, names, addresses,
  // prices or arbitrary notification data. The signed-in app fetches details.
  void message;
  let response: Response;
  try {
    response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(process.env.EXPO_ACCESS_TOKEN?.trim()
          ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN.trim()}` }
          : {}),
      },
      body: JSON.stringify([{
        to: token,
        title: "nowww",
        body: "Open nowww to review your update.",
        data: { type: "NOTIFICATION_UPDATE", href: "/notifications" },
        sound: "default",
        priority: "high",
        ttl,
        // Android drops a notification whose channel the app never created, so
        // these names must match the channels registered in mobile/src/push.ts.
        channelId: policy.channelId,
      }]),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    return retry(e instanceof Error ? e.message : "Expo push unreachable");
  }

  if (response.status === 429 || response.status >= 500) {
    return retry(`Expo returned ${response.status}`);
  }
  if (!response.ok) return permanent(`Expo rejected the request (${response.status})`);

  let ticket: ExpoTicket | undefined;
  try {
    const payload = (await response.json()) as { data?: ExpoTicket | ExpoTicket[] };
    ticket = Array.isArray(payload.data) ? payload.data[0] : payload.data;
  } catch {
    return retry("Expo returned an unreadable response");
  }

  if (ticket?.status === "ok") return sent();
  const error = ticket?.details?.error;
  // Expo says the app was uninstalled or the token was regenerated.
  if (error === "DeviceNotRegistered") return gone(ticket?.message || "Device is no longer registered");
  if (error === "MessageRateExceeded") return retry("Expo rate limit");
  return permanent(ticket?.message || "Expo did not accept the message");
}
