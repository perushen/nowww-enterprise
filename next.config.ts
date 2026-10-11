import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Compile the non-secret target into client bundles. Private process.env
  // lookups are not available in the browser and cannot enforce preview auth.
  env: { NEXT_PUBLIC_NOWWW_DEPLOYMENT_ENV: process.env.VERCEL_ENV || "local" },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      { key: "X-Frame-Options", value: "DENY" },
    ] }, { source: "/auth/:path*", headers: [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Cache-Control", value: "no-store" },
      { key: "X-Frame-Options", value: "DENY" },
    ] }];
  },
  transpilePackages: ["mapbox-gl"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "nowww.co.za" },
      { protocol: "https", hostname: "*.supabase.co" },
    ],
  },
};

export default nextConfig;
