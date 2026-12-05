import { androidAppLinks } from "@/lib/android-app-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const association = androidAppLinks(
    process.env.ANDROID_APP_LINKS_SHA256_FINGERPRINTS,
    process.env.ANDROID_APP_LINKS_ALLOWED_PATHS,
    process.env.ANDROID_APP_LINKS_NATIVE_FILTERS_VERIFIED === "true",
  );
  return Response.json(association ?? { error: "App association is not configured" }, {
    status: association ? 200 : 404,
    headers: {
      "Cache-Control": association ? "public, max-age=300" : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
