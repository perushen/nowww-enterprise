# nowww — Platform Technical Document

**Document type:** Historical snapshot (July 2026), not current release evidence
**Product:** nowww multi-vertical super-app (rides, commerce, delivery)  
**Brand roles:** Customers · Merchants (stores) · Generals (fulfilimodal operators) · Admin/ops  
**AI concierge:** Noah (powered by Grok / xAI)  
**Primary corridor (pilot):** KZN South Coast — Umkomaas → Transkei border  
**Production URL:** https://nowww-enterprise.vercel.app  
**Live tech brief (HTML):** https://nowww-enterprise.vercel.app/tech-brief  
**Health API:** https://nowww-enterprise.vercel.app/api/health  
**Version / status:** Historical claims below are unverified for the current release. See docs/PILOT.md and docs/OPS.md for current gates.
**Document date:** 2026-07-18  

---

## 1. Executive summary

nowww is a South African multi-service marketplace that combines rides, food and multi-vertical retail (beauty, liquor, cannabis, fashion, pharmacy, grocery) in one product. Demand is created by customers (including via Noah, an AI concierge). Supply is provided by partner merchants and Generals (operators who complete rides and deliveries). Payments are card-based via Stripe in ZAR. Live in-app notifications keep customers, stores and Generals in sync through the full booking lifecycle, including OTP-secured handover.

The production platform is deployed, database-backed, admin-locked, and end-to-end verified for a **closed soft pilot** (invited merchants, Generals and customers). Open public community onboarding (formal KYC queue + SMS/push field alerts) is the next phase.

---

## 2. Problem and opportunity

National super-app density concentrates in metros. KZN South Coast towns (Umkomaas through Port Edward and toward the Transkei border) are under-served by multi-vertical coverage. Tourism peaks and permanent-resident weekday demand create two curves that a single multi-service network can capture better than fragmented single-purpose apps. Local merchants and operators already move goods and people informally; nowww digitises trust, payment, tracking and handover.

**Pilot towns (indicative):** Umkomaas, Craigieburn/Magabeni, Scottburgh, Park Rynie, Pennington, Hibberdene, Port Shepstone, Margate/Uvongo, Port Edward, and border communities toward the Eastern Cape.

---

## 3. Product capabilities

### 3.1 Customer
- Guided onboarding (`/onboard/customer`)
- Ride booking with transparent ZAR estimates
- Universal order flow and category marketplaces (liquor, cannabis, fashion, beauty, food, pharmacy)
- Noah AI concierge for multi-intent requests
- Live order/trip tracking, OTP for handover, in-app notification bell and toast alerts
- Stripe card checkout (demo fallback for non-card testing)

### 3.2 Merchants (stores)
- Guided partner onboarding with vertical selection and compliance checklists (incl. 18+ where applicable)
- Product catalogue management (add/hide products)
- Live demand for matching verticals
- **Accept & prepare** action that notifies the customer in real time
- Live alerts for new and paid orders

### 3.3 Generals (operators)
- Guided onboarding (vehicle, documents checklist)
- Go online / offline; earnings summary
- Open job board (paid jobs prioritised)
- Full job lifecycle: accept → start → arrived (outside) → complete with customer OTP
- Live job-request and paid-job alerts

### 3.4 Enterprise admin
- GMV, bookings, users, vendors dashboards
- Locked in production to allowlisted admin emails (Supabase session)
- Tech brief and settings/integration status

---

## 4. Technical architecture

| Layer | Technology |
|-------|------------|
| Web application | Next.js (App Router), TypeScript, Tailwind CSS v4, Zustand |
| AI | xAI Grok (OpenAI-compatible SDK) — Noah concierge |
| Database | PostgreSQL (Neon) + Prisma 7 (node-postgres adapter) |
| Authentication | Supabase Auth (magic link / password) + server identity resolution |
| Payments | Stripe Checkout + signed webhooks (ZAR cards); demo pay for pilot drills |
| Maps | Mapbox GL + geocoding |
| Mobile (scaffold) | Expo Router (iOS/Android), EAS build profiles |
| Hosting | Vercel (web); Docker Compose option for local Postgres |

### 4.1 Domain model (core entities)
- **User** — roles: USER (customer), DRIVER (General), VENDOR (merchant), ADMIN  
- **Vendor** + **Product** — store catalogue and service verticals  
- **Driver** — vehicle, ONLINE / BUSY / OFFLINE, live location  
- **Booking** — type, status lifecycle, payment status, pickup/dropoff, OTP  
- **Notification** — per-user inbox with typed events and deep links  

### 4.2 Booking lifecycle
`PENDING → ASSIGNED → IN_PROGRESS → ARRIVED → COMPLETED` (or `CANCELLED`)

Payment status is orthogonal to dispatch: a paid booking remains claimable (`PENDING`) until a General accepts. This prevents paid jobs from becoming stuck without an operator.

### 4.3 Notification fanout (live ecosystems)
Events are written to the notification store and surfaced via ~3.5–4s polling, in-app toasts, and optional browser notifications.

| Event | Customer | Merchant | General |
|-------|----------|----------|---------|
| Booking / order created | Order confirmed + OTP | ORDER_PLACED (matching vertical) | JOB_REQUEST (if online/busy) |
| Payment received | PAYMENT_RECEIVED | ORDER_PAID | JOB_PAID |
| Merchant accepts | MERCHANT_ACCEPTED (store preparing) | — | — |
| General assigned | DRIVER_ASSIGNED | lifecycle (commerce) | JOB_ACCEPTED |
| En route / arrived | TRIP_STARTED / DRIVER_ARRIVED (+ OTP) | lifecycle | — |
| Completed / cancelled | TRIP_COMPLETED / BOOKING_CANCELLED | lifecycle | JOB_COMPLETED / JOB_CANCELLED |

### 4.4 Security controls
- Production `/admin` and bulk admin APIs locked to `ADMIN_EMAILS` via middleware + Supabase  
- Bookings list scoped by identity (anonymous = empty)  
- OTP codes stripped from bulk/list payloads; shown only to booking owner on track  
- Server secrets (Stripe, XAI, webhook signing) never exposed to the client  
- Enterprise demo open-admin flag must remain unset in production  

---

## 5. Service verticals

| Type | Description | Notes |
|------|-------------|--------|
| RIDE | Passenger transport | Fare estimate + Mapbox |
| DELIVERY / GROCERY | Parcel and grocery | Commerce + General |
| LIQUOR | Licensed liquor | 18+ age gate |
| CANNABIS | Legal cannabis where permitted | 18+ age gate |
| FASHION | Apparel / fashion retail | Merchant catalogue |
| BEAUTY | Beauty / personal care | Merchant catalogue |
| PHARMACY | Pharmacy items | Merchant catalogue |

---

## 6. Key URLs and APIs (production)

| Purpose | URL / path |
|---------|------------|
| Production app | https://nowww-enterprise.vercel.app |
| Join / portals | /join |
| Customer onboard | /onboard/customer |
| General onboard | /onboard/driver |
| Merchant onboard | /onboard/merchant |
| Noah agent | /agent |
| Track booking | /track/[id] |
| Health (JSON) | /api/health |
| Bookings | /api/bookings |
| Checkout | /api/checkout |
| Stripe webhook | /api/webhooks/stripe |
| Notifications | /api/notifications |
| Driver jobs | /api/drivers/jobs |
| Merchant order ack | /api/vendors/orders/ack |

---

## 7. Implementation status (code milestones)

| # | Milestone | Status |
|---|-----------|--------|
| 1 | Next.js app scaffold (TS, Tailwind, ESLint) | Done |
| 2 | Prisma domain model + Postgres | Done |
| 3 | Brand design system | Done |
| 4 | Consumer IA (Home / Feed / Ride / Offers / Orders) | Done |
| 5 | Universal order + Grok AI | Done |
| 6 | Booking E2E + service layer | Done |
| 7 | Mapbox live map + geocoding | Done |
| 8 | Stripe Checkout + webhooks | Done |
| 9 | Supabase auth + admin allowlist | Done |
| 10 | Enterprise admin console | Done |
| 11 | Tracking UI + OTP handover | Done |
| 12 | Multi-role onboarding | Done |
| 13 | In-app notifications + job fanout | Done |
| 14 | Expo mobile scaffold + EAS | Partial (binaries not store-submitted) |
| 15 | Document verification + approval queue | Planned (before open public) |
| 16 | SMS / push job alerts | Planned (field reliability) |
| 17 | Stripe ZAR cards in production | Done |
| 18 | Live multi-ecosystem notifications | Done |
| 19 | Soft pilot readiness (closed cohort) | Done |

**Ops integrations (live health):** database, AI, Supabase, Stripe (+ webhook), Mapbox — all configured. Required env vars present. Milestone score from health: 10/10 complete.

---

## 8. Verification and quality

Historical verification notes (not current evidence; fixture-writing commands must only run against isolated test environments):

1. **Platform E2E** (`npm run e2e`) — surfaces, onboarding, ride lifecycle, liquor/merchant prepare, payments, notifications, security, DB assertions (58 checks, all passing).  
2. **Smoke** (`npm run smoke`) — health, pages, booking create, isolation.  
3. **Notify lifecycle** (`npm run smoke:notify`) — driver notify, merchant notify, arrive → outside alert, OTP complete.  
4. **Fixture rehearsal** (`npm run pilot:ready`) — isolated synthetic scorecard; skipped/missing required evidence is incomplete, and even a complete fixture suite requires independent UAT.

**Current release posture:** Not established by this historical document or fixture scorecard. Recheck the actual release and pilot gates before any launch decision.

---

## 9. Pilot plan (Phase A — closed cohort)

**Horizon:** weeks 0–4 (soft launch)  
**Corridor:** Umkomaas → Scottburgh → Hibberdene → Port Shepstone → Margate → Port Edward → toward Transkei border  

**Supply targets**
- 10–25 Generals (recruited / known locally)  
- 5–15 merchants (food, essentials, licensed liquor where legal)  

**Demand**
- Soft launch via community groups, tourism partners, clinics  
- Ops: WhatsApp desk + locked admin console; daily job health review  

**Success metrics (indicative)**
| Metric | Target |
|--------|--------|
| Weekly completed jobs | ≥ 200 by week 8 |
| Active Generals (7-day) | ≥ 20 with ≥ 3 trips each |
| Active merchants (7-day) | ≥ 10 with ≥ 1 order each |
| Median pickup ETA (hub towns) | ≤ 12 min peak / ≤ 18 min off-peak |
| OTP completion rate | ≥ 95% of arrived trips |
| General 4-week retention | ≥ 40% |

---

## 10. Roadmap after pilot

**Phase B (community-ready hardening, weeks 4–12)**  
Document upload + pending/approved states; admin review queue; SMS or push for field Generals; reassignment on cancel; mobile preview builds; legal pages (terms, privacy, 18+).

**Phase C (scale, 12+)**  
Open public signup after gates prove out; second corridor; store listings; multi-region config; analytics/BI for GMV by town.

---

## 11. Indicative 6-month pilot budget (ZAR)

**Corridor:** Umkomaas to Transkei border (KZN South Coast)  
**Range:** R1.85m (low) · **R2.65m (base)** · R3.45m (high)

| Category | Base (ZAR) | Notes |
|----------|------------|--------|
| Product & engineering | 720,000 | Full-stack + mobile, verification, SMS/push, ops tooling |
| General acquisition & incentives | 480,000 | Sign-on, peak bonuses, training |
| Merchant acquisition & catalogue | 220,000 | Onboarding, photos, promo co-funding |
| Customer demand (local) | 350,000 | Hyperlocal + tourism packs |
| Cloud, maps, AI, payment fees | 180,000 | Vercel, Neon, Mapbox, Grok, Stripe, SMS |
| Ops base (South Coast) | 400,000 | Pilot lead, support, field presence |
| Compliance, insurance, legal | 180,000 | Contracts, privacy, licensed verticals |
| Contingency (~12%) | 120,000 | Buffer |
| **Base total** | **~2,650,000** | |

**Use of funds (approx.):** Build & reliability 30% · Supply 28% · Demand 14% · Ops 16% · Infra/compliance/contingency 12%.

**Funding gates (example):** M0 kickoff 15% · M1 soft supply 25% · M2 demand traction 30% · M3 hardening 20% · M4 go/no-go 10%.

---

## 12. Risks and mitigations

| Risk | Mitigation |
|------|------------|
| Lower density than metro Durban | Tight geo fence; hub towns first with minimum General SLAs |
| Patchy connectivity | In-app polling UX; planned SMS/push for field |
| Age-gated goods compliance | Partner only checklist-verified stores; ID at delivery |
| Weather / N2 disruption | ETA buffers; clear cancel policy |
| Admin / data exposure | Production admin lock; identity-scoped bookings; OTP redaction |

---

## 13. What is in scope for soft pilot vs not yet

### Ready now (soft pilot)
- Multi-role guided onboarding  
- Multi-vertical catalogue and category markets  
- Stripe ZAR cards + webhook settlement + payment fanout  
- Live in-app notifications across customers, stores, Generals  
- OTP-secured trip/order completion  
- Locked enterprise admin  
- Automated E2E and pilot readiness verification  

### Next (open community / scale)
- Formal document upload and approval queue  
- SMS / FCM push for Generals offline browser  
- Full legal content pages and insurance packaging  
- Public app store binaries for mobile  
- Open unvetted self-serve at scale  

---

## 14. One-paragraph form answer (short)

nowww is a production multi-vertical marketplace (rides + commerce + delivery) for South Africa, live at https://nowww-enterprise.vercel.app. Stack: Next.js, PostgreSQL/Prisma, Supabase Auth, Stripe ZAR, Mapbox, Grok AI (Noah). Three ecosystems—customers, merchants, Generals—are connected by live notifications and an OTP handover lifecycle. Soft pilot readiness is verified end-to-end for a closed KZN South Coast cohort; remaining work for open community is formal KYC and SMS/push. Health endpoint reports enterprise.ready=true with admin locked and Stripe webhooks configured.

---

## 15. Contact / ops notes

- **Admin access:** allowlisted emails only (`ADMIN_EMAILS`) via Supabase sign-in  
- **Join network:** https://nowww-enterprise.vercel.app/join  
- **Read-only release checks:** `SMOKE_BASE_URL=https://nowww.co.za npm run pilot:preflight`; never run fixture-writing commands against production.
- **Classification:** Historical internal reference; revalidate before external use

---

*End of technical document.*
