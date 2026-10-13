import { androidAppLinks } from "@/lib/android-app-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const association = androidAppLinks(process.env.ANDROID_APP_LINKS_SHA256_FINGERPRINTS);
  return Response.json(association || { error: "Production Android signing association is not configured" }, {
    status: association ? 200 : 404,
    headers: { "Cache-Control": association ? "public, max-age=300" : "no-store" },
  });
}
