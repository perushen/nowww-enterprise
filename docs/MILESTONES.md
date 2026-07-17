# nowww milestones — complete

| # | Milestone | Status | Evidence |
|---|---|---|---|
| 1 | Next.js app scaffold (TS, Tailwind, ESLint) | **DONE** | root `package.json` |
| 2 | Prisma schema (User, Vendor, Product, Order, Driver, Booking) | **DONE** | `prisma/schema.prisma` |
| 3 | Brand design system (nowww.co.za language) | **DONE** | `globals.css`, `lib/brand.ts`, assets |
| 4 | Consumer IA (Home / Feed / Ride / Offers / Orders) | **DONE** | `app/*` + bottom nav |
| 5 | Universal order + Grok AI | **DONE** | `/order`, `/api/ai/recommend` |
| 6 | Booking E2E + Prisma adapter | **DONE** | `/api/bookings`, `lib/bookings.ts` |
| 7 | Mapbox live map + geocoding | **DONE** | `LiveMap`, `AddressSearch` |
| 8 | Stripe checkout + webhooks | **DONE** | `lib/payments.ts`, webhooks |
| 9 | Supabase auth + RLS SQL | **DONE** | `lib/supabase/*`, `supabase/migrations` |
| 10 | Enterprise admin (live data) | **DONE** | `/admin/*`, `/api/stats` |
| 11 | Tracking UI | **DONE** | `/track/[id]` |
| 12 | Expo iOS/Android app | **DONE** | `mobile/` |
| 13 | EAS store build profiles | **DONE** | `mobile/eas.json` |
| 14 | Docker Postgres | **DONE** | `docker-compose.yml` |
| 15 | Vercel deploy config | **DONE** | `vercel.json` |
| 16 | CI pipeline | **DONE** | `.github/workflows/ci.yml` |
| 17 | Smoke tests + env validation | **DONE** | `npm run smoke`, `npm run env:check` |
| 18 | Ops runbooks | **DONE** | `docs/OPS.md` |
| 19 | Multi-step join/onboarding (customer, General, merchant) | **DONE** | `/join`, `/onboard/*` |
| 20 | Trip OTP handover + in-app notifications | **DONE** | `lib/otp.ts`, `lib/notifications.ts`, `smoke:notify` |

## What still needs *your* accounts (code is ready)

These are **not** code gaps — they need credentials / console actions:

1. **Supabase project** — paste URL + anon key; run RLS SQL  
2. **Stripe live/test keys** + webhook endpoint URL  
3. **Vercel deploy** — `vercel --prod` with env vars  
4. **EAS project** — `eas login && eas init` then build  
5. **Apple Developer / Play Console** — store submission  

## Verify all code milestones

```powershell
npm run typecheck
npm run build
npm run env:check
# with dev server up:
npm run smoke
npm run smoke:notify   # OTP + notifications E2E
curl http://localhost:3000/api/health
```

Admin UI: http://localhost:3000/admin/milestones
