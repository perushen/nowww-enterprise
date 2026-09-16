# NOWWW laptop evacuation report

Prepared 16 September 2026 on the machine being pawned. Continuity work only: no product change,
no infrastructure change, nothing deleted, no credential revoked, no history rewritten.

## Executive status

**READY WITH WARNINGS**

The source is fully recoverable from GitHub and rebuilds on a clean machine with no secrets at all.
Development, review and testing from an Android phone work today. Two warnings, neither of which
risks the code: **publishing a new version still needs this laptop** until Vercel is connected to
GitHub (a one-time browser action, five minutes, listed below), and **the live site is three days
behind `main`** — the Paystack work is committed and safe but not deployed.

## Remote recovery

| | |
|---|---|
| Repository | `perushen/nowww-enterprise` (private) |
| Remote | `https://github.com/perushen/nowww-enterprise.git` |
| Production branch | `main` at **`ab98387`**, verified present on `origin/main` |
| Other branches | `pilot-hardening` (`4c7a382`) and `codex/enterprise-onboarding-transport` (`3529c57`), both pushed; each contains **0 commits** not already in `main` |
| Stashes | none |
| Worktrees / submodules | none |
| Tracked size | 2.18 MiB |

Nothing was uncommitted when this began, and nothing is uncommitted now.

## Work preserved

One commit was created, `ab98387`, containing continuity changes only:

- `.env.example` now names **every** variable the code reads (47), with safe descriptions and no
  values. Thirty-odd were previously undocumented, including the Vertex AI, dispatch and tooling
  settings. The four the platform injects (`NODE_ENV`, `VERCEL_ENV`, `VERCEL_URL`,
  `VERCEL_OIDC_TOKEN`) are listed as platform-provided.
- `mobile/.env.example` is now tracked. The root `.env*` ignore rule had been swallowing it, so the
  mobile app's variable names existed nowhere but this disk.
- CI now runs the test suite, and no longer references the retired xAI secret.
- `.nvmrc` pins Node 22, matching CI.
- README's stack table said Grok and Stripe; corrected to Vertex AI and Paystack.
- `MOBILE_CONTINUITY.md` added: the phone-only operating guide.

## Build verification

Run from a **fresh clone with every `.env` file removed**, in a separate directory:

| Step | Result |
|---|---|
| `npm ci` | Pass. Note: npm 11 blocks postinstall scripts, so Prisma is not generated at install; the `build` script generates it itself, and CI runs `prisma generate` explicitly. |
| `npx prisma generate` | Pass |
| `npm run typecheck` | Pass |
| `npm run lint` | **1 error** — `tests/paystack.mts:5` uses `any`. Pre-existing on `main`, reproduces identically on this machine. **Existing defect, not an evacuation blocker**; CI treats lint as non-blocking. |
| `npm test` | Pass — **340 of 340**, with no database and no secret |
| `npm run build` | Pass — compiled in 23s with only a syntactically valid dummy `DATABASE_URL` |
| `npm run typecheck:mobile` | Not run in the clean room (needs a second install under `mobile/`). CI runs it on every push. |

The important result: **the whole suite and the production build need no secret**, so a cloud agent
can prove its work before you merge.

## Cloud/mobile readiness

Full instructions are in `MOBILE_CONTINUITY.md`. In short:

1. claude.ai/code (browser or Claude app) → connect GitHub → `perushen/nowww-enterprise`.
2. The agent branches, changes, runs `npm ci && npm run typecheck && npm test && npm run build`, opens a pull request.
3. GitHub Actions re-runs everything on the pull request; you read the diff and the green tick on your phone and merge.
4. Rollback is available from the Vercel dashboard on a phone at any time, with no laptop.

## Secrets and security

Nothing secret is in Git, and nothing secret appears in this report.

- **Scan result:** `.env` has never been committed in any branch's history. Three tracked files match
  secret-shaped patterns and all three are safe: `.env.example` (a localhost template URL),
  `lib/env.ts` (prefix-detection code), `tests/paystack.mts` (a fake fixture key).
- **On this disk, unencrypted:** `.env`, `.env.backup-before-vapid`, `mobile/.env`, and
  `AppData/Roaming/gcloud/application_default_credentials.json` (Google ADC, account
  `trade247.intelligence@gmail.com`).
- **Signed-in sessions on this machine:** GitHub, via Git Credential Manager storing a token in
  Windows Credential Manager; the Vercel CLI; gcloud; and whatever your browser holds for Vercel,
  GitHub, Supabase, Neon, Paystack and Google.
- **Safe to revoke:** none of the above is a sole means of access. Production Vertex AI uses Workload
  Identity Federation through Vercel, so the local ADC file is a development convenience only;
  removing it cannot lock you out. GitHub and Vercel both remain reachable by password plus your
  second factor, so confirm your recovery codes are somewhere other than this laptop **before** you
  sign anything out.

## Manual actions before pawning

- [ ] **Connect Vercel to GitHub** — Vercel → `nowww-enterprise` → Settings → Git → Connect
      `perushen/nowww-enterprise`, production branch `main`. Without this you cannot publish from a phone.
- [ ] **Decide on deploying `main`** — the live site is three days behind. Tell me and I will deploy
      from here before the laptop goes, or do it yourself from Vercel once Git is connected.
- [ ] **Confirm GitHub and Vercel recovery codes and your second factor are off this laptop.**
- [ ] **Copy `.env` somewhere safe you control** (a password manager entry, not cloud storage or chat).
      Every value is also in the Vercel project, so this is a convenience copy.
- [ ] Optionally add GitHub repo secrets `NOWWW_APP_URL` and `NOWWW_CRON_SECRET` to switch the
      recovery sweep from daily to every five minutes.
- [ ] **Sign out on this machine, in this order, and only after the boxes above:**
      `npx vercel logout` → `gcloud auth revoke --all` and delete the local ADC file →
      remove the `github.com` entry from Windows Credential Manager → sign out of browser sessions →
      delete `.env`, `.env.backup-before-vapid`, `mobile/.env`.
- [ ] **Save the local-only folder** `Desktop\nowww enterprise` (11 MB: Lighthouse reports,
      screenshots, an old source zip). It is in no repository. Keep it or discard it deliberately.

## Outstanding risks

1. **Publishing depends on this laptop** until Vercel is connected to GitHub. Highest priority.
2. **Live site is behind `main`** (`ab98387` local, last deploy three days old).
3. **Payments are not configured on the live site**: `/api/health` reports provider `paystack`,
   `paymentsConfigured: false`, `paymentMode: unset`, and no payment webhook. Stripe is on test keys.
   A pilot cannot take money in this state. Pre-existing, unrelated to the evacuation.
4. **Database work needs credentials that are not in the repository.** Schema changes can be written
   from a phone but must not be applied by an agent; see `MIGRATION_BASELINE.md`.
5. **One lint error** in a test file, as above.
6. **Pickup pins unconfirmed** for pilot stores, affecting delivery distance estimates.

## Recovery test — proving a new machine works

```bash
git clone https://github.com/perushen/nowww-enterprise.git
cd nowww-enterprise
git rev-parse --short HEAD          # expect ab98387 or later on main
npm ci
npx prisma generate
npm run typecheck
npm test                            # 340 passing, no secrets needed
DATABASE_URL="postgresql://user:pass@localhost:5432/db" npm run build
```

This exact sequence was run on this machine, from a clean clone with no `.env` present, and passed.
To run the app against real data you additionally need the values named in `.env.example`, which live
in the Vercel project.

## Verdict

**NOT YET SAFE TO POWER OFF AND PAWN** — for one reason only: until Vercel is connected to GitHub,
this laptop is the only way to publish a new version of NOWWW. The code itself is fully safe, fully
pushed, and provably rebuildable without this machine.

Connect Vercel to GitHub, work through the checklist above, and it becomes **SAFE TO POWER OFF AND PAWN**.
