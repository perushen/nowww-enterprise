import { appleAppLinks } from "@/lib/apple-app-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const association = appleAppLinks(
    process.env.IOS_APP_LINKS_TEAM_ID,
    process.env.IOS_APP_LINKS_BUNDLE_ID,
    process.env.IOS_APP_LINKS_ALLOWED_PATHS,
    process.env.IOS_APP_LINKS_NATIVE_ENTITLEMENT_VERIFIED === "true",
  );
  return Response.json(association ?? { error: "App association is not configured" }, {
    status: association ? 200 : 404,
    headers: {
      "Cache-Control": association ? "public, max-age=300" : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
