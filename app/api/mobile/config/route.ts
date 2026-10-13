import { mobilePublicConfig } from "@/lib/mobile-public-config";
import { publicSupabaseConfig } from "@/lib/supabase/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Build/bootstrap configuration, equivalent to public keys embedded in a mobile bundle. */
export async function GET() {
  const config = mobilePublicConfig(publicSupabaseConfig());
  return Response.json(config ? { configured: true, ...config } : { configured: false }, {
    status: config ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
