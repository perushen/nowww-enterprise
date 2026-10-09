import { publicSupabaseConfig } from "./supabase/config";

 type IntegrationFlags = {
  database: boolean;
  ai: boolean;
  supabase: boolean;
  stripe: boolean;
  paystack: boolean;
  yoco: boolean;
  mapbox: boolean;
};

export function hasSupabase() {
  return Boolean(publicSupabaseConfig());
}

/**
 * Which Stripe account production is pointed at.
 *
 * The single most important fact about a payment integration is whether it is
 * taking real money, and "the variables are set" does not answer that. The mode
 * is derived from the key prefix; no part of the key itself is returned.
 */
export function stripeMode(): "test" | "live" | "unset" {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return "unset";
  if (key.startsWith("sk_test_")) return "test";
  if (key.startsWith("sk_live_")) return "live";
  return "unset";
}

export function hasStripe() {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

export function paymentProvider(): "stripe" | "paystack" | "yoco" {
  return process.env.PAYMENT_PROVIDER === "yoco" ? "yoco" : process.env.PAYMENT_PROVIDER === "paystack" ? "paystack" : "stripe";
}
export function yocoMode(): "test" | "live" | "unset" {
  const key = process.env.YOCO_SECRET_KEY?.trim();
  return key?.startsWith("sk_test_") ? "test" : key?.startsWith("sk_live_") ? "live" : "unset";
}
export function hasYoco() {
  const mode = yocoMode();
  return mode === "test" || (mode === "live" && process.env.YOCO_LIVE_ENABLED === "true");
}
export function paystackMode(): "test" | "live" | "unset" {
  const key = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (key?.startsWith("sk_test_")) return "test";
  if (key?.startsWith("sk_live_")) return "live";
  return "unset";
}
export function hasPaystack() {
  const mode = paystackMode();
  return mode === "test" || (mode === "live" && process.env.PAYSTACK_LIVE_ENABLED === "true");
}
/**
 * Whether this deployment may move money OUT.
 *
 * A separate switch from `hasPaystack()` on purpose. A key that can take a
 * payment and a key that can send one are the same string, but they are not the
 * same risk: a leaked charging key lets somebody bill a card and get refused by
 * the bank, while a leaked transfer key empties the balance. So transfers stay
 * off until somebody turns them on deliberately, and they are off by default in
 * every environment including production.
 *
 * It also fails closed for the thing this codebase cannot check: whether
 * Paystack has enabled Transfers for this South African account at all. Until
 * that is confirmed with the provider, this stays false and payouts are
 * recorded by hand, which works and is proven.
 */
export function transfersConfigured() {
  return (
    paymentProvider() === "paystack" &&
    hasPaystack() &&
    process.env.PAYSTACK_TRANSFERS_ENABLED === "true"
  );
}

export function hasPayments() {
  return paymentProvider() === "yoco" ? hasYoco() : paymentProvider() === "paystack" ? hasPaystack() : hasStripe();
}
export function paymentMode() {
  return paymentProvider() === "yoco" ? yocoMode() : paymentProvider() === "paystack" ? paystackMode() : stripeMode();
}

export function hasMapbox() {
  const t = process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim();
  return Boolean(t && t.startsWith("pk."));
}

/**
 * Vertex AI is reachable: a project to bill, and some credential to try.
 *
 * Ambient Application Default Credentials cannot be confirmed without asking
 * Google for a token, so a true here means configured, not proven working.
 */
 function hasAi() {
  const project = process.env.GOOGLE_CLOUD_PROJECT?.trim() || process.env.GCP_PROJECT_ID?.trim();
  if (!project) return false;
  return Boolean(
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON?.trim() ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim() ||
      project,
  );
}

 function hasDatabase() {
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
    paystack: hasPaystack(),
    yoco: hasYoco(),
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
      title: "Vertex AI recommendations",
      status: f.ai ? "done" : "partial",
      detail: f.ai
        ? "GOOGLE_CLOUD_PROJECT set; credentials resolved through ADC"
        : "Set GOOGLE_CLOUD_PROJECT and give the runtime Application Default Credentials",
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
      title: "Payment checkout + webhooks",
      status: "partial",
      detail: hasPayments() ? `${paymentProvider()} configured in ${paymentMode()} mode; verify account activation and webhooks` : `Configure ${paymentProvider()} before accepting orders`,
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
/**
 * Configuration that is not merely incomplete but actively unsafe.
 *
 * Prisma treats the shadow database as disposable and resets it during
 * `migrate dev`, so pointing it at the real database would destroy live data.
 * These are reported separately from missing keys because they must block a
 * release rather than degrade a feature.
 */
export function configHazards(): string[] {
  const hazards: string[] = [];
  const database = process.env.DATABASE_URL?.trim();
  const shadow = process.env.SHADOW_DATABASE_URL?.trim();
  if (database && shadow && database === shadow) {
    hazards.push(
      "SHADOW_DATABASE_URL points at DATABASE_URL. Prisma resets the shadow database, so this would destroy live data.",
    );
  }
  const quoteSecret = process.env.NOAH_QUOTE_SECRET?.trim();
  if (quoteSecret && quoteSecret.length < 32) {
    hazards.push("NOAH_QUOTE_SECRET is shorter than 32 characters. Signed quotes are weakly protected.");
  }
  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const localOrigin = Boolean(origin) && (origin!.includes("localhost") || origin!.includes("127.0.0.1"));
  if (process.env.VERCEL_ENV === "production" && localOrigin) {
    hazards.push("NEXT_PUBLIC_APP_URL is a local address in production. Payment redirects would leave the deployment.");
  }
  return hazards;
}
export function validateEnv(strict = false): {
  ok: boolean;
  missingRequired: string[];
  missingOptional: string[];
  hazards: string[];
  flags: IntegrationFlags;
} {
  const required = ["DATABASE_URL"];
  const optional = [
    "GOOGLE_CLOUD_PROJECT",
    "NEXT_PUBLIC_MAPBOX_TOKEN",
    "PAYSTACK_SECRET_KEY",
    "YOCO_SECRET_KEY",
    "YOCO_WEBHOOK_SECRET",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "NEXT_PUBLIC_APP_URL",
  ];

  const missingRequired = required.filter((k) => !process.env[k]?.trim());
  const missingOptional = optional.filter((k) => !process.env[k]?.trim());
  const hazards = configHazards();

  if (strict && missingRequired.length) {
    throw new Error(
      `Missing required env: ${missingRequired.join(", ")}`,
    );
  }
  if (strict && hazards.length) {
    throw new Error(`Unsafe configuration: ${hazards.join(" ")}`);
  }

  return {
    ok: missingRequired.length === 0 && hazards.length === 0,
    missingRequired,
    missingOptional,
    hazards,
    flags: integrationFlags(),
  };
}
