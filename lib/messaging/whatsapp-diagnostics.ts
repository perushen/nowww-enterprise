import { whatsappConfigured, whatsappGraphVersion } from "@/lib/messaging/whatsapp";

type ProviderCheck = {
  ok: boolean;
  httpStatus: number | null;
  code: number | null;
  subcode: number | null;
  reason: "accepted" | "token_rejected" | "provider_refused" | "provider_unreachable";
};

function numeric(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

/** Read-only provider probes. Never return provider text, IDs, tokens or account data. */
export async function whatsAppProviderDiagnostics() {
  const version = whatsappGraphVersion();
  if (!whatsappConfigured() || !version) return { configured: false };
  const token = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!.trim();
  async function probe(path: string): Promise<ProviderCheck> {
    try {
      const response = await fetch(`https://graph.facebook.com/${version}/${path}?fields=id`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) return { ok: true, httpStatus: response.status, code: null, subcode: null, reason: "accepted" };
      const body = await response.json().catch(() => null);
      const code = numeric(body?.error?.code);
      const subcode = numeric(body?.error?.error_subcode);
      return { ok: false, httpStatus: response.status, code, subcode,
        reason: code === 190 ? "token_rejected" : "provider_refused" };
    } catch {
      return { ok: false, httpStatus: null, code: null, subcode: null, reason: "provider_unreachable" };
    }
  }
  const [tokenCheck, phoneAccess] = await Promise.all([probe("me"), probe(phoneNumberId)]);
  return { configured: true, apiVersion: version, tokenCheck, phoneAccess };
}
