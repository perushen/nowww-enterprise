# nowww go-live checklist

## Already live locally

- Web app + admin
- Postgres (Prisma)
- Grok AI
- Mapbox
- Demo pay / demo auth

## Step 1 — Git

```powershell
cd $env:USERPROFILE\nowww-enterprise
git init
git add .
git commit -m "chore: nowww enterprise platform go-live ready"
# create empty GitHub repo, then:
# git remote add origin https://github.com/YOU/nowww-enterprise.git
# git push -u origin main
```

## Step 2 — Production database (required for Vercel)

Option A: [Neon](https://console.neon.tech) free Postgres  
Option B: [Supabase](https://supabase.com) Postgres (Database settings → connection string)  
Option C: Railway / Render Postgres  

Copy the **pooled** connection string into Vercel as `DATABASE_URL`.

Then locally (or via CI):

```powershell
$env:DATABASE_URL="postgresql://..."
npx prisma db push
npm run db:seed
```

## Step 3 — Vercel web deploy

```powershell
npm i -g vercel
vercel login
vercel link
vercel env add DATABASE_URL
vercel env add XAI_API_KEY
vercel env add NEXT_PUBLIC_MAPBOX_TOKEN
vercel env add NEXT_PUBLIC_APP_URL
# optional:
vercel env add STRIPE_SECRET_KEY
vercel env add NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
vercel env add STRIPE_WEBHOOK_SECRET
vercel env add NEXT_PUBLIC_SUPABASE_URL
vercel env add NEXT_PUBLIC_SUPABASE_ANON_KEY
vercel env add ADMIN_EMAILS
vercel env add ADMIN_REQUIRE_AUTH

vercel --prod
```

Set `NEXT_PUBLIC_APP_URL` to your Vercel URL (e.g. `https://nowww-enterprise.vercel.app`).

## Step 4 — Supabase Auth (optional but recommended)

1. Create project → Settings → API  
2. Copy URL + anon key → Vercel env  
3. Auth → URL config:
   - Site URL: production URL
   - Redirect: `https://YOUR_DOMAIN/api/auth/callback`
4. SQL Editor → paste `supabase/migrations/001_profiles_rls.sql`  
5. Promote admin:

```sql
update public.profiles set role = 'ADMIN' where email = 'you@email.com';
```

6. Vercel: `ADMIN_REQUIRE_AUTH=true`, `ADMIN_EMAILS=you@email.com`

## Step 5 — Stripe (optional real payments)

1. [dashboard.stripe.com](https://dashboard.stripe.com/apikeys) test keys  
2. Webhooks → add `https://YOUR_DOMAIN/api/webhooks/stripe`  
3. Events listed in `docs/OPS.md`  
4. Set `STRIPE_*` on Vercel, redeploy  

## Step 6 — Mobile store builds

```powershell
cd mobile
npm i -g eas-cli
eas login
eas init
# set EXPO_PUBLIC_API_URL to your Vercel URL in eas.json production env
eas build -p android --profile preview
```

## Verify production

```
https://YOUR_DOMAIN/api/health
https://YOUR_DOMAIN/admin/milestones
https://YOUR_DOMAIN/ride
```
