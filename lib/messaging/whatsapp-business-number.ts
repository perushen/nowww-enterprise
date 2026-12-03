import { unstable_cache } from "next/cache";
import { logEvent, newRequestId } from "@/lib/observability";
import { whatsappGraphVersion, whatsappNumber } from "@/lib/messaging/whatsapp";

function businessNumber(value: unknown): string | null {
  if (typeof value !== "string" || !/^\+?[\d\s().-]+$/.test(value.trim())) return null;
  const digits = whatsappNumber(value);
  return digits && /^[1-9]\d{9,14}$/.test(digits) ? digits : null;
}

/** Read only the public contact for the number assigned to this deployment. */
export async function lookupBusinessNumber(phoneId: string, version: string, expectedNumber?: string): Promise<string | null> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!token || !/^\d+$/.test(phoneId) || !/^v\d{1,3}\.\d{1,2}$/.test(version)) return null;
  try {
    const response = await fetch(`https://graph.facebook.com/${version}/${phoneId}?fields=id,display_phone_number,status,account_mode`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000),
    });
    const body = await response.json();
    if (!response.ok) {
      const code = body?.error?.code;
      const subcode = body?.error?.error_subcode;
      logEvent("warn", "whatsapp.business_contact", {
        requestId: newRequestId(), status: response.status, outcome: "provider_refused",
        reason: `code=${Number.isSafeInteger(code) ? code : "unknown"} subcode=${Number.isSafeInteger(subcode) ? subcode : "unknown"}`,
      });
      return null;
    }
    if (body?.id !== phoneId) return null;
    const status = ["CONNECTED", "PENDING", "DISCONNECTED", "UNVERIFIED", "FLAGGED", "BANNED", "RESTRICTED", "OFFLINE"].find(value => value === body.status) ?? "UNKNOWN";
    const mode = ["LIVE", "SANDBOX"].find(value => value === body.account_mode) ?? "UNKNOWN";
    const number = businessNumber(body.display_phone_number);
    const usable = status === "CONNECTED" && mode === "LIVE" && Boolean(number) &&
      (!expectedNumber || expectedNumber === number);
    logEvent(usable ? "info" : "warn", "whatsapp.business_contact", {
      requestId: newRequestId(), outcome: usable ? "registration_ready" : "registration_unavailable",
      reason: `status=${status} mode=${mode}`,
    });
    return usable ? number : null;
  } catch {
    logEvent("warn", "whatsapp.business_contact", { requestId: newRequestId(), outcome: "provider_unavailable" });
    return null;
  }
}

// Cache only the validated public number or a short-lived negative result.
const cachedLookup = unstable_cache(lookupBusinessNumber, ["whatsapp-business-contact-v2"], { revalidate: 300 });

export async function publicWhatsAppNumber(): Promise<string | null> {
  const configured = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER?.trim();
  const expected = configured ? businessNumber(configured) : null;
  if (configured && !expected) return null;
  const id = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const version = whatsappGraphVersion();
  if (!id || !version || !process.env.WHATSAPP_ACCESS_TOKEN?.trim()) return null;
  const number = await cachedLookup(id, version, expected ?? undefined);
  return process.env.WHATSAPP_PUBLIC_CHAT_PAUSED === "true" ? null : number;
}
