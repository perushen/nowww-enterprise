import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";

// The private test runner is the only non-loopback entry point. Neither a
// deployed Next server nor a local development server can opt into Neon.
export function neonFixtureTarget() {
  if (process.env.NODE_ENV !== "test" || process.env.VERCEL_ENV ||
      process.env.FRESHSTOP_NEON_TEST !== "br-snowy-rice-aqkkebpb" ||
      !process.argv[1]?.endsWith("/scripts/neon-rehearsal/run.mjs")) return false;
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    return url.protocol === "postgresql:" && url.username === "rehearsal_owner" &&
      url.hostname === "ep-steep-queen-aqksrmox.c-8.us-east-1.aws.neon.tech" &&
      (!url.port || url.port === "5432") && url.pathname === "/freshstop_rehearsal" &&
      !!url.password && !url.hash &&
      ["?sslmode=require", "?channel_binding=require&sslmode=require",
        "?sslmode=require&channel_binding=require"].includes(url.search);
  } catch {
    return false;
  }
}

export function localFreshStop() {
  return isLocalDemoAllowed() && process.env.FRESHSTOP_FIXTURE === "true" &&
    (neonFixtureTarget() || /^postgresql:\/\/pilot@127\.0\.0\.1:\d+\/nowww_freshstop_\d+$/.test(process.env.DATABASE_URL ?? ""));
}
export const fixturePackId = "fixture-freshstop-pack";
