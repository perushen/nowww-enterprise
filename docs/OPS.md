# nowww operations runbook

## Local stack

```powershell
# DB
npx prisma dev

# API + web
npm run dev

# Optional: Stripe webhooks
stripe listen --forward-to localhost:3000/api/webhooks/stripe
# copy whsec_… → STRIPE_WEBHOOK_SECRET in .env, restart npm run dev
```

## Stripe (cards)

1. Dashboard → Developers → API keys → set `STRIPE_SECRET_KEY` + `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
2. Webhooks → Add endpoint  
   `https://nowww-enterprise.vercel.app/api/webhooks/stripe`
3. Select events:
   - `checkout.session.completed`
   - `checkout.session.expired`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `payment_intent.payment_failed`
   - `charge.refunded`
4. Copy signing secret → `STRIPE_WEBHOOK_SECRET`

**Idempotency:** `markBookingPaid` no-ops if already `PAID`. Checkout reuses open Stripe sessions.

## Ozow Instant EFT (South Africa)

1. Merchant admin: https://merchant.ozow.com  
2. Create a site → copy **Site Code**, **Private Key**, optional **API Key**  
3. Env (Vercel + local `.env`):
   ```env
   OZOW_SITE_CODE=...
   OZOW_PRIVATE_KEY=...
   OZOW_API_KEY=...
   OZOW_IS_TEST=true
   ```
4. Notify URL: `https://nowww-enterprise.vercel.app/api/webhooks/ozow`  
5. App auto-sets success / cancel / error URLs

**Checkout**

```http
POST /api/checkout
{ "bookingId": "...", "provider": "ozow" | "stripe" | "demo" | "auto" }
```

UI shows **Ozow EFT** and **Card (Stripe)** when both are configured. Prefer Ozow for SA by default when `auto`.

## Supabase Auth + RLS

1. Create project at https://supabase.com  
2. Auth → URL config:  
   - Site URL: `https://YOUR_DOMAIN`  
   - Redirect: `https://YOUR_DOMAIN/api/auth/callback`  
   - Local: `http://localhost:3000/api/auth/callback`
3. Set env:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=
   NEXT_PUBLIC_SUPABASE_ANON_KEY=
   ADMIN_EMAILS=admin@nowww.app
   ADMIN_REQUIRE_AUTH=true
   ```
4. SQL Editor → run `supabase/migrations/001_profiles_rls.sql`
5. Optional: promote admin  
   ```sql
   update public.profiles set role = 'ADMIN' where email = 'admin@nowww.app';
   ```

**RLS summary**

| Policy | Effect |
| --- | --- |
| select/update own profile | `auth.uid() = id` |
| cannot self-elevate | role locked to current |
| admin select/update all | `role = 'ADMIN'` |

App bookings still use Prisma Postgres; Supabase holds identity (`profiles`). `/api/auth/sync` upserts Prisma `User`.

## Admin access matrix

| Config | Behaviour |
| --- | --- |
| No Supabase (local) | Admin open (local demo) |
| Supabase + default | Admin requires login + `ADMIN_EMAILS` |
| `ADMIN_ALLOW_PUBLIC=true` | Open admin on **non-production** only |
| `ENTERPRISE_DEMO=true` | Open admin even on production (sales demos only) |
| `ADMIN_REQUIRE_AUTH=true` | Always require auth for `/admin` + `/api/stats|users|vendors` |
| `VERCEL_ENV=production` | Admin locked by default (ignores `ADMIN_ALLOW_PUBLIC`) |

### Production enterprise checklist

1. Ensure `ENTERPRISE_DEMO` is **unset** (production locks admin automatically)
2. Set `ADMIN_EMAILS` to ops emails (must match Supabase sign-in)
3. Set `STRIPE_WEBHOOK_SECRET` + webhook → `/api/webhooks/stripe`
4. Optional: Ozow Instant EFT keys for SA EFT
5. Confirm `/api/health` → `enterprise.ready: true` and `enterprise.gaps: []`

### Bootstrap admin (production)

1. Open https://nowww-enterprise.vercel.app/auth/sign-in?next=/admin  
2. **Sign up** with an email in `ADMIN_EMAILS` (default `admin@nowww.app`)  
3. Confirm email if Supabase requires it, then sign in  
4. `/api/auth/sync` promotes allowlisted emails to Prisma `ADMIN`  
5. You should land on `/admin` with live GMV / users / vendors  

### Stripe webhook (production)

Endpoint (already created for test mode):

`https://nowww-enterprise.vercel.app/api/webhooks/stripe`

Events: `checkout.session.completed`, `checkout.session.expired`,  
`checkout.session.async_payment_*`, `payment_intent.payment_failed`, `charge.refunded`.

Signing secret → Vercel env `STRIPE_WEBHOOK_SECRET` (then redeploy).

**Data isolation:** `GET /api/bookings` returns only the caller's bookings (or all for admin). OTP codes are stripped from list/admin bulk responses; customers see OTP on create + track.

## Mapbox

`NEXT_PUBLIC_MAPBOX_TOKEN=pk.…`  
Token scopes: styles, fonts, geocoding (public token is fine for client maps).

## EAS mobile store builds

```powershell
cd mobile
npm i -g eas-cli
eas login
eas init   # sets projectId in app.config / extra.eas
```

### Android (Play)

```powershell
eas build -p android --profile preview     # APK internal
eas build -p android --profile production  # AAB
eas submit -p android --profile production
```

### iOS (App Store) — requires macOS + Apple Developer

```powershell
eas build -p ios --profile production
eas submit -p ios --profile production
```

Set production API:

```env
EXPO_PUBLIC_API_URL=https://api.nowww.co.za
```

Update `eas.json` → `submit.production.ios` with real Apple IDs.

## Health

```
GET /api/health
```

Returns DB up/down + integration flags (ai, supabase, stripe, mapbox).

## Deploy checklist

- [ ] `DATABASE_URL` production Postgres  
- [ ] `npm run build` green  
- [ ] `XAI_API_KEY`  
- [ ] Mapbox `pk.` token  
- [ ] Stripe keys + webhook  
- [ ] Supabase + RLS migration  
- [ ] `NEXT_PUBLIC_APP_URL`  
- [ ] `ADMIN_EMAILS` + `ADMIN_REQUIRE_AUTH=true`  
- [ ] Mobile `EXPO_PUBLIC_API_URL` + EAS projectId  
