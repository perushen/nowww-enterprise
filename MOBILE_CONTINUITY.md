# Running NOWWW without the laptop

Written for a phone. You review and approve; an agent does the typing, testing and Git work.

## The repository

| | |
|---|---|
| Repo | `perushen/nowww-enterprise` (private) |
| Branch that ships | `main` |
| Other branches | `pilot-hardening`, `codex/enterprise-onboarding-transport` — both fully merged into `main`, kept only as history |
| Live site | https://nowww.co.za (Vercel project `nowww-enterprise`) |

Everything needed to rebuild the project is in the repository. What is **not** in it, by design: `.env`,
any key, and the signed-in CLI sessions. Those live in Vercel, Google Cloud, Supabase, Paystack and GitHub.

## Starting a session from the phone

1. Open **claude.ai/code** (browser or the Claude app) and sign in.
2. Connect GitHub, then pick `perushen/nowww-enterprise`.
3. Say what you want changed. The agent branches, edits, runs the checks and opens a pull request.
4. You read the diff on the phone and merge when it looks right.

The same repo also opens in GitHub Codespaces or any cloud IDE if you prefer one.

## Commands the agent should run

```bash
npm ci               # install exactly what the lockfile says
npm run typecheck    # TypeScript
npm run lint         # ESLint
npm test             # the suite: no database and no secret needed
npm run build        # production build
npm run ci           # all of the above, including the mobile typecheck
```

`npm test` and `npm run typecheck` work on a bare cloud machine with no secrets. `npm run build`
needs `DATABASE_URL` to be set to something syntactically valid; it does not need a real database.

## Checks on every pull request

GitHub Actions (`.github/workflows/ci.yml`) runs install, Prisma generate, typecheck, lint, tests and
the production build on each push and pull request to `main`. Read that green tick before merging;
it is the main safety net when you cannot run anything yourself.

## Publishing to nowww.co.za

**Today this needs the laptop.** Every live deploy so far went out with `npx vercel --prod` from this
machine, and the Vercel project is not connected to GitHub, so merging to `main` publishes nothing.

To fix that once, from any browser:

1. Vercel → project `nowww-enterprise` → **Settings → Git** → **Connect Git Repository**.
2. Choose `perushen/nowww-enterprise`, production branch `main`.

After that: merging a pull request into `main` deploys to nowww.co.za, and every other branch gets its
own preview link to check first. Nothing else changes, and the environment variables already in Vercel
are used exactly as they are now.

## Rolling back

From the Vercel dashboard on the phone: project → **Deployments** → pick the last deployment that was
good → **Instant Rollback** (or **Promote to Production**). This works whether or not Git is connected,
and needs no laptop. Rolling back the site does **not** undo a database migration.

## Database and migrations — the careful part

- The database is Neon Postgres. Migrations are additive and are applied deliberately, never by the build.
- Do **not** let an agent run `prisma migrate deploy`, `prisma db push`, `prisma migrate reset` or any
  seed script against production. The history was repaired by hand once already; see `MIGRATION_BASELINE.md`.
- A schema change from the phone should stop at the pull request. Applying it needs `DATABASE_URL`,
  which is not in the repository, and should be done by someone with the Neon credentials.
- Safe to run anywhere: reading the schema, writing a migration file, changing application code.

## Where each secret lives (names only)

| What | Where it is configured |
|---|---|
| App runtime secrets (database, Supabase, Paystack, Stripe, Mapbox, VAPID, cron) | Vercel project → Settings → Environment Variables |
| Names and meanings of every variable | `.env.example` in the repo (names only, never values) |
| Noah / Vertex AI | Google Cloud Workload Identity Federation — Vercel supplies a short-lived token, so there is no key to lose |
| Recovery sweep (every 5 minutes) | GitHub repo secrets `NOWWW_APP_URL` and `NOWWW_CRON_SECRET` — not set yet; until they are, the workflow exits quietly and Vercel's daily cron is the only sweep |
| Mobile app | `mobile/.env.example` lists the names; Expo builds need an Expo account |

Never paste a real value into a chat, an issue, a commit or a cloud session.

## Working safely with agents

- Let them branch and open pull requests. Do not let them push straight to `main`.
- Require the CI tick before merging.
- Anything touching money, auth, merchant isolation or driver assignment deserves a careful read;
  those paths are meant to fail closed.
- Agents cannot deploy, and should not be given production credentials to try.

## If something breaks and you are on a phone

1. Roll back in Vercel (above). The site is back within a minute.
2. Check https://nowww.co.za/api/health — it reports payment mode, AI auth and any gaps.
3. Open an issue describing what you saw; let an agent investigate on a branch.
4. Only then work forward to a fix, reviewed and merged as usual.

## Still outstanding

- **Vercel is not connected to GitHub**, so merging does not publish. One-time browser action above.
- **Recovery sweep secrets are not set**, so the five-minute sweep does not run; Vercel's daily cron
  is the fallback until either the secrets are added or the plan is upgraded.
- **Stripe is on test keys**; Paystack is the South African path. Going live also needs
  `NOWWW_LIVE_TRANSPORT=true`, or every ride and delivery quote refuses by design.
- **Pickup pins are unconfirmed** for the pilot stores, which affects delivery distances.
