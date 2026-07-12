export type IntegrationFlags = {
  database: boolean;
  ai: boolean;
  supabase: boolean;
  stripe: boolean;
  ozow: boolean;
  mapbox: boolean;
};

export function hasSupabase() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim(),
  );
}

export function hasStripe() {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

export function hasMapbox() {
  const t = process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim();
  return Boolean(t && t.startsWith("pk."));
}

export function hasOzow() {
  return Boolean(
    process.env.OZOW_SITE_CODE?.trim() &&
      process.env.OZOW_PRIVATE_KEY?.trim(),
  );
}

export function hasAi() {
  return Boolean(process.env.XAI_API_KEY?.trim());
}

export function hasDatabase() {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function appUrl() {
  if (process.env.NEXT_PUBLIC_APP_URL?.trim()) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  }
  if (process.env.VERCEL_URL) {
    const host = process.env.VERCEL_URL.replace(/^https?:\/\//, "");
    return `https://${host}`;
  }
  return "http://localhost:3000";
}

export function integrationFlags(): IntegrationFlags {
  return {
    database: hasDatabase(),
    ai: hasAi(),
    supabase: hasSupabase(),
    stripe: hasStripe(),
    ozow: hasOzow(),
    mapbox: hasMapbox(),
  };
}

export type Milestone = {
  id: string;
  title: string;
  status: "done" | "partial" | "blocked";
  detail: string;
};

/** Runtime milestone report for ops dashboards */
export function milestoneReport(): Milestone[] {
  const f = integrationFlags();
  return [
    {
      id: "web-app",
      title: "Web super-app (Feed/Ride/Offers/Orders)",
      status: "done",
      detail: "Consumer routes and AppShell live",
    },
    {
      id: "admin",
      title: "Enterprise admin console",
      status: "done",
      detail: "Live stats, orders, users, vendors",
    },
    {
      id: "prisma",
      title: "Prisma domain model + Postgres",
      status: f.database ? "done" : "blocked",
      detail: f.database ? "DATABASE_URL set" : "Set DATABASE_URL",
    },
    {
      id: "ai",
      title: "Grok AI recommendations",
      status: f.ai ? "done" : "partial",
      detail: f.ai ? "XAI_API_KEY live" : "Demo UI works; set XAI_API_KEY for real AI",
    },
    {
      id: "mapbox",
      title: "Mapbox live maps + geocoding",
      status: f.mapbox ? "done" : "partial",
      detail: f.mapbox
        ? "Token configured"
        : "Set NEXT_PUBLIC_MAPBOX_TOKEN (pk.…)",
    },
    {
      id: "stripe",
      title: "Stripe Checkout + webhooks",
      status: f.stripe ? "done" : "partial",
      detail: f.stripe
        ? "Stripe keys set (add webhook secret in prod)"
        : "Demo pay works without keys",
    },
    {
      id: "ozow",
      title: "Ozow Instant EFT (SA)",
      status: f.ozow ? "done" : "partial",
      detail: f.ozow
        ? "Ozow site code + private key configured"
        : "Set OZOW_SITE_CODE + OZOW_PRIVATE_KEY (+ optional API key)",
    },
    {
      id: "supabase",
      title: "Supabase Auth + RLS",
      status: f.supabase ? "done" : "partial",
      detail: f.supabase
        ? "Auth configured — run supabase/migrations/001_profiles_rls.sql"
        : "Demo local session; set Supabase URL + anon key",
    },
    {
      id: "mobile",
      title: "iOS / Android (Expo + EAS)",
      status: "done",
      detail: "mobile/ ready — eas build for store binaries",
    },
    {
      id: "deploy",
      title: "Deploy config (Vercel + Docker)",
      status: "done",
      detail: "vercel.json + docker-compose.yml",
    },
    {
      id: "ci",
      title: "CI pipeline",
      status: "done",
      detail: ".github/workflows/ci.yml",
    },
  ];
}

/** Soft validation for ops scripts (does not throw on optional secrets). */
export function validateEnv(strict = false): {
  ok: boolean;
  missingRequired: string[];
  missingOptional: string[];
  flags: IntegrationFlags;
} {
  const required = ["DATABASE_URL"];
  const optional = [
    "XAI_API_KEY",
    "NEXT_PUBLIC_MAPBOX_TOKEN",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
    "OZOW_SITE_CODE",
    "OZOW_PRIVATE_KEY",
    "OZOW_API_KEY",
    "OZOW_IS_TEST",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "NEXT_PUBLIC_APP_URL",
  ];

  const missingRequired = required.filter((k) => !process.env[k]?.trim());
  const missingOptional = optional.filter((k) => !process.env[k]?.trim());

  if (strict && missingRequired.length) {
    throw new Error(
      `Missing required env: ${missingRequired.join(", ")}`,
    );
  }

  return {
    ok: missingRequired.length === 0,
    missingRequired,
    missingOptional,
    flags: integrationFlags(),
  };
}
