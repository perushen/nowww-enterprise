// Diagnose a paused production rollout through Meta's read-only management API.
// Emit only aggregate counts, registration enums and numeric error codes.
const env = process.env;
if (env.VERCEL_ENV === "production" && env.WHATSAPP_PUBLIC_CHAT_PAUSED === "true") {
  const account = env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
  const phone = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const version = env.WHATSAPP_API_VERSION?.trim() || "v21.0";
  const token = env.WHATSAPP_ACCESS_TOKEN?.trim();

  async function read(path) {
    try {
      const response = await fetch(`https://graph.facebook.com/${version}/${account}/${path}`, {
        headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(5000),
      });
      const body = await response.json();
      if (response.ok && Array.isArray(body.data)) {
        return { rows: body.data, hasMore: Boolean(body.paging?.next) };
      }
      return { http: response.status, code: Number.isSafeInteger(body?.error?.code) ? body.error.code : null };
    } catch { return { unavailable: true }; }
  }

  if (/^\d+$/.test(account || "") && /^\d+$/.test(phone || "") && /^v\d{1,3}\.\d{1,2}$/.test(version) && token) {
    const [numbers, apps] = await Promise.all([
      read("phone_numbers?fields=id,status,account_mode&limit=100"),
      read("subscribed_apps?limit=100"),
    ]);
    const current = numbers.rows?.find(item => item?.id === phone);
    const status = ["CONNECTED", "PENDING", "DISCONNECTED", "UNVERIFIED", "FLAGGED", "BANNED", "RESTRICTED", "OFFLINE", "MIGRATED"].find(s => s === current?.status);
    const mode = ["LIVE", "SANDBOX"].find(s => s === current?.account_mode);
    console.info("whatsapp.registration_check", JSON.stringify({
      numbers: numbers.rows ? {
        matched: Boolean(current), status: status ?? "UNKNOWN", mode: mode ?? "UNKNOWN",
        otherLiveConnected: numbers.rows.filter(item => item?.id !== phone && item?.status === "CONNECTED" && item?.account_mode === "LIVE").length,
        more: numbers.hasMore,
      } : numbers,
      subscriptions: apps.rows ? { count: apps.rows.length, more: apps.hasMore } : apps,
    }));
  }
}
