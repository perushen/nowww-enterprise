/**
 * Temporary public tech brief.
 * Remove `/tech-brief` and this module when no longer needed.
 */

export const TECH_BRIEF_META = {
  title: "nowww technical brief",
  version: "1.1",
  classification: "Public temporary document",
  corridor: "KZN South Coast: Umkomaas to Transkei border",
  temporary: true,
  updated: "2026-07-17",
} as const;

export type CodeMilestone = {
  id: number;
  title: string;
  status: "done" | "partial" | "planned";
  evidence: string;
};

export const CODE_MILESTONES: CodeMilestone[] = [
  {
    id: 1,
    title: "Next.js app scaffold (TS, Tailwind, ESLint)",
    status: "done",
    evidence: "package.json, App Router",
  },
  {
    id: 2,
    title: "Prisma domain model + Postgres",
    status: "done",
    evidence: "User, Vendor, Product, Driver, Booking, Notification",
  },
  {
    id: 3,
    title: "Brand design system (nowww language)",
    status: "done",
    evidence: "globals.css, lib/brand.ts, official logo",
  },
  {
    id: 4,
    title: "Consumer IA (Home / Feed / Ride / Offers / Orders)",
    status: "done",
    evidence: "app/* + AppShell",
  },
  {
    id: 5,
    title: "Universal order + Vertex AI",
    status: "done",
    evidence: "/order, /api/ai/recommend, /api/agent/order",
  },
  {
    id: 6,
    title: "Booking E2E + service layer",
    status: "done",
    evidence: "lib/bookings.ts, /api/bookings",
  },
  {
    id: 7,
    title: "Mapbox live map + geocoding",
    status: "done",
    evidence: "LiveMap, AddressSearch",
  },
  {
    id: 8,
    title: "Stripe Checkout + webhooks",
    status: "done",
    evidence: "lib/payments.ts, /api/webhooks/stripe",
  },
  {
    id: 9,
    title: "Supabase auth + admin allowlist",
    status: "done",
    evidence: "magic link, ADMIN_EMAILS, middleware lock",
  },
  {
    id: 10,
    title: "Enterprise admin console",
    status: "done",
    evidence: "/admin/* (auth-gated)",
  },
  {
    id: 11,
    title: "Tracking UI + OTP handover",
    status: "done",
    evidence: "/track/[id], lib/otp.ts, arrive → complete",
  },
  {
    id: 12,
    title: "Multi-role onboarding (customer, General, merchant)",
    status: "done",
    evidence: "/join, /onboard/*",
  },
  {
    id: 13,
    title: "In-app notifications + job fanout",
    status: "done",
    evidence: "lib/notifications.ts, smoke:notify",
  },
  {
    id: 14,
    title: "Expo mobile scaffold + EAS profiles",
    status: "partial",
    evidence: "mobile/ ready; store binaries not submitted",
  },
  {
    id: 15,
    title: "Document verification + approval queue",
    status: "planned",
    evidence: "Required before open public onboarding",
  },
  {
    id: 16,
    title: "SMS / push job alerts for Generals",
    status: "planned",
    evidence: "Replace browser-only alerts for field reliability",
  },
  {
    id: 17,
    title: "Stripe Checkout (ZAR cards)",
    status: "done",
    evidence: "Keys + webhook live; demo fallback; Ozow removed",
  },
  {
    id: 18,
    title: "Live multi-ecosystem notifications",
    status: "done",
    evidence: "Customer / merchant / General fanout + LiveToasts; e2e + pilot:ready",
  },
  {
    id: 19,
    title: "Soft pilot readiness (closed cohort)",
    status: "done",
    evidence: "enterprise.ready + full E2E path on production",
  },
];

export const ARCHITECTURE = {
  stack: [
    { layer: "Web", tech: "Next.js App Router, Tailwind v4, Zustand" },
    { layer: "AI", tech: "Google Vertex AI (Gemini), Application Default Credentials" },
    { layer: "Database", tech: "PostgreSQL (Neon) + Prisma 7 (pg adapter)" },
    { layer: "Auth", tech: "Supabase Auth (magic link / password) + demo headers" },
    { layer: "Payments", tech: "Stripe Checkout + webhooks (ZAR cards)" },
    { layer: "Maps", tech: "Mapbox GL + Geocoding" },
    { layer: "Mobile", tech: "Expo Router (iOS / Android), EAS profiles" },
    { layer: "Deploy", tech: "Vercel (web) + Docker Compose (local Postgres option)" },
  ],
  domains: [
    "User (roles: USER, DRIVER/General, VENDOR, ADMIN)",
    "Vendor + Product catalogue",
    "Driver profile + ONLINE / BUSY / OFFLINE",
    "Booking lifecycle: PENDING → ASSIGNED → IN_PROGRESS → ARRIVED → COMPLETED",
    "PaymentStatus + Stripe / demo rails",
    "Notification inbox + trip OTP (otpCode, otpVerified)",
  ],
  security: [
    "Production /admin locked to ADMIN_EMAILS via middleware + Supabase session",
    "Bulk APIs (/api/stats, /api/users, /api/vendors) require admin session",
    "GET /api/bookings scoped by identity (anonymous empty; self vs admin)",
    "OTP stripped from list/admin bulk payloads; revealed only to booking customer",
    "Server secrets never shipped to client (Stripe, webhook signing); AI uses ADC, not a stored key",
  ],
};

export const IMPLEMENTATION_PLAN = {
  phases: [
    {
      id: "A",
      name: "South Coast pilot (closed cohort)",
      weeks: "0-4",
      outcomes: [
        "Corridor live: Umkomaas → Scottburgh → Hibberdene → Port Shepstone → Margate → Port Edward → toward Transkei border towns",
        "10-25 Generals onboarded (known / recruited locally)",
        "5-15 merchants (food, essentials, licensed liquor where legal)",
        "Customer soft launch (community groups, tourism partners, clinics)",
        "Ops: WhatsApp desk + admin console; daily job health review",
      ],
      engineering: [
        "Freeze brand: Generals naming; no competitor language",
        "Pilot corridor geo defaults (Durban South / South Coast lat-lng seeds)",
        "Pilot flag / invite-only messaging on /join (optional env)",
        "Admin tech brief (this page) for funders and ops",
      ],
    },
    {
      id: "B",
      name: "Community-ready hardening",
      weeks: "4-12",
      outcomes: [
        "Document upload + pending/approved General & merchant states",
        "Admin review queue for IDs, licences, CIPC, vehicle disc",
        "SMS or push for job requests (field Generals offline browser)",
        "Reassignment path when General cancels mid-trip",
        "Mobile preview builds for Generals (EAS)",
      ],
      engineering: [
        "Schema: verificationStatus on Driver / Vendor",
        "Storage bucket for docs (Supabase Storage or S3-compatible)",
        "Notify providers: Twilio / WhatsApp Business / FCM",
        "Legal pages: terms, privacy, General agreement, 18+ policy",
      ],
    },
    {
      id: "C",
      name: "Scale & multi-corridor",
      weeks: "12+",
      outcomes: [
        "Open public signup after approval gates prove out",
        "Second corridor (e.g. North Coast or inland KZN) using playbook",
        "Store listings for consumer + General apps",
        "Partnerships: tourism boards, taxi associations, local retailers",
      ],
      engineering: [
        "Multi-region config, surge zones, service-area polygons",
        "Analytics warehouse / BI for GMV by town",
        "CI performance budgets and synthetic monitors",
      ],
    },
  ],
};

/** Indicative ZAR pilot budget - 6 months, South Coast corridor */
export const FUNDING = {
  currency: "ZAR",
  horizon: "6-month pilot",
  corridor: "Umkomaas to Transkei border (KZN South Coast)",
  summaryTotal: {
    low: 1_850_000,
    base: 2_650_000,
    high: 3_450_000,
  },
  lineItems: [
    {
      category: "Product & engineering",
      base: 720_000,
      notes:
        "2-3 engineers (full-stack + mobile), verification features, SMS/push, ops tooling",
    },
    {
      category: "General acquisition & incentives",
      base: 480_000,
      notes:
        "Sign-on, peak bonuses, fuel support weeks 1-8, training sessions in 4 towns",
    },
    {
      category: "Merchant acquisition & catalogue",
      base: 220_000,
      notes: "Onboarding staff, photo shoots, first-month promo co-funding",
    },
    {
      category: "Customer demand (local)",
      base: 350_000,
      notes:
        "Hyperlocal digital + radio/community, tourism partner packs, clinic/retail QR",
    },
    {
      category: "Cloud, maps, AI, payments fees",
      base: 180_000,
      notes: "Vercel, Neon, Mapbox, Vertex AI, Stripe fees buffer, SMS",
    },
    {
      category: "Ops base (South Coast)",
      base: 400_000,
      notes:
        "Pilot lead + support agents, vehicle for field visits, co-working/pop-up desk",
    },
    {
      category: "Compliance, insurance, legal",
      base: 180_000,
      notes: "Contracts, privacy, contingency for licensed verticals, insurance review",
    },
    {
      category: "Contingency (12%)",
      base: 120_000,
      notes: "Buffer for fuel spikes, weather, extended training",
    },
  ],
  useOfFundsPct: [
    { label: "Build & reliability", pct: 30 },
    { label: "Supply (Generals + merchants)", pct: 28 },
    { label: "Demand (customers)", pct: 14 },
    { label: "Ops & presence on corridor", pct: 16 },
    { label: "Infra + compliance + contingency", pct: 12 },
  ],
  milestonesFunding: [
    {
      gate: "M0 - Kickoff",
      amount: "15%",
      trigger: "Team contracted, corridor map frozen, admin access live",
    },
    {
      gate: "M1 - Soft supply",
      amount: "25%",
      trigger: "15+ Generals approved, 8+ merchants live, first 50 completed jobs",
    },
    {
      gate: "M2 - Demand traction",
      amount: "30%",
      trigger: "500 completed jobs, ≥40% week-4 retention of Generals",
    },
    {
      gate: "M3 - Hardening",
      amount: "20%",
      trigger: "Verification queue live, SMS/push live, 1,500 jobs cumulative",
    },
    {
      gate: "M4 - Go / no-go scale",
      amount: "10%",
      trigger: "Unit economics review; decision to open public or extend pilot",
    },
  ],
};

export const PILOT_MOTIVATION = {
  corridorName: "KZN South Coast (Umkomaas → Transkei border)",
  towns: [
    "Umkomaas",
    "Craigieburn / Magabeni",
    "Scottburgh",
    "Park Rynie",
    "Pennington",
    "Hibberdene",
    "Port Shepstone",
    "Margate / Uvongo",
    "Port Edward",
    "Border communities toward the Eastern Cape (Transkei side)",
  ],
  whyUnserved: [
    "National super-app density clusters in metros (Durban CBD, Umhlanga, JHB, CPT). South Coast towns often sit outside reliable multi-vertical coverage.",
    "Tourism + permanent residents create two demand curves (weekend/holiday peaks and weekday essentials) that national players under-serve off-peak.",
    "Long linear N2 / R61 geography rewards a single multi-service network (ride + meal + parcel + licensed 18+) more than five single-purpose apps.",
    "Local merchants and Generals already move goods and people informally; digitising trust, pay, and tracking is a step-change without requiring metro-scale fleets day one.",
    "Public transport gaps for last-mile (clinic, school, taxi rank to home) create ride and parcel demand that fits nowww's General model.",
  ],
  opportunity: [
    "Beach tourism + second-home owners: predictable seasonal GMV spikes.",
    "Cross-border edge towns toward Transkei: parcel and essentials corridors with weak formal last-mile options.",
    "Licensed liquor / pharmacy / grocery: sticky recurring baskets once merchants trust payouts.",
    "Brand ownership: become the default network for the South Coast before metro-first competitors prioritise the strip.",
  ],
  risks: [
    "Lower absolute density than Durban - mitigate with tight geo fence and minimum General SLAs in 4 hub towns first.",
    "Connectivity patches - offline-friendly General UX and SMS job pings matter more than on fibre-rich ridges.",
    "Licensing for age-gated goods - only partner verified stores; ID check on delivery remains mandatory.",
    "Weather and road events (N2) - build ETA buffers and transparent cancel policy.",
  ],
  successMetrics: [
    { metric: "Weekly completed jobs", target: "≥ 200 by week 8" },
    { metric: "Active Generals (7-day)", target: "≥ 20 with ≥ 3 trips each" },
    { metric: "Active merchants (7-day)", target: "≥ 10 with ≥ 1 order each" },
    { metric: "Median pickup ETA (hub towns)", target: "≤ 12 min peak / ≤ 18 min off-peak" },
    { metric: "OTP completion rate", target: "≥ 95% of arrived trips" },
    { metric: "General 4-week retention", target: "≥ 40%" },
  ],
};

export const ACCESS_CONTROL = {
  path: "/tech-brief",
  firewall: [
    "Public route - no authentication required",
    "Ops admin console at /admin remains locked to ADMIN_EMAILS",
    "Document is temporary: remove /tech-brief + lib/tech-brief.ts when archived",
  ],
};
