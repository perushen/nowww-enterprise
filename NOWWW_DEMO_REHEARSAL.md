# NOWWW pilot and demo rehearsal

> **Pilot scope update — 11 October 2026:** Halal certification is not a general FreshStop/Food Lover’s pilot or demo gate. Certified halal commerce is DEFERRED until an approved halal butcher is onboarded. The default demonstration is a mutton curry for eight without a halal claim. Earlier requirements for general certification are superseded; evidence remains required for any explicitly requested dietary claim, or Noah must report it as unavailable. Merchant consent, current stock/prices, payment, fulfilment and release evidence remain mandatory. See [scope and acceptance rules](docs/pilot/HALAL_SCOPE_DEFERRAL.md).

Planning window: week beginning **12 October 2026**, subject to the founder's actual merchant/demo schedule. Current status: **NOT RUN / NO-GO — BLOCKERS REMAIN**. This is a capture protocol, not a finished video, live release approval or TRL certification. Preserve the existing lockup, copy, typography, colours and 3D icon design; capture the approved interface without redesigning it.

## Critical path

| Sequence | Owner / action | Evidence needed before proceeding |
| --- | --- | --- |
| 1 | Founder/SRE: securely configure isolated staging | Vercel branch Preview DATABASE_URL, staging Supabase public auth names, quote secret, app origin, Paystack test configuration; GitHub staging DIRECT_URL + identity variables; no Production credential copying |
| 2 | Engineering/SRE: review candidate, stage and migrate with authorisation | Exact deployed SHA, fresh current CI, validated database identity/history, migration/schema agreement and recovery point; protected access retained |
| 3 | Merchant/commercial owner: supply approved operating data | Actual current products/prices/pack sizes/stock, evidence for explicitly requested dietary claims, verified pickup, agreed service area/hours, consent and trained merchant/General/support owners |
| 4 | QA and participants: complete the same order through 18 steps | Actual sandbox checkout/webhook, merchant preparation, physical collection/handover, customer updates, admin trace and reconciliation; separate role sessions |
| 5 | Independent reviewers: exercise failures and release controls | Stock/price changes, rejected/duplicate/pending payment, merchant rejection/refund, wrong code, no-driver/delivery exception, tenant denial, worker outage, alerts and restore |
| 6 | Founder/producer: record and approve the demo | Reviewed clean rehearsal, recording consent, truthful on-screen mode/scope labels and redacted footage. Live pilot authorisation remains separate |

If a gate fails, preserve the failure, repair it and repeat the affected journey. A screenshot of saved configuration, a Ready deployment or fixture replay does not clear the next gate. Merchant hours/service-zone enforcement and ordinary stock controls remain named gaps until implemented and independently operated; a supervised recording cannot erase those launch blockers.

## Exact setup locations

- Vercel: project **nowww-enterprise → Settings → Environment Variables → Preview**, branch **codex/noah-constraints-2-2**. DATABASE_URL is the isolated staging runtime connection; Supabase transaction pooler 6543 may be appropriate for the app. Save new variables before redeploying that candidate.
- GitHub: **perushen/nowww-enterprise → Settings → Environments → staging**. Secret **DIRECT_URL** is the isolated staging session/direct connection on 5432. Variables **MIGRATION_DB_HOST**, **MIGRATION_DB_NAME**, **MIGRATION_DB_USER** must independently match its host, database and decoded user. No password belongs in these three variables.
- Supabase: select the actual **nowww-staging** project → **Connect → ORMs → Prisma**. Privately replace the password placeholder in its strings, URI-encode password characters where needed, and retain verified TLS. Public auth settings and service credentials must belong to that same staging project.
- Paystack: existing dashboard → **Settings → API Keys & Webhooks → Test Mode**. Staging webhook is that exact staging origin's `/api/webhooks/paystack`; the callback is its `/checkout/success?provider=paystack`. Keep live payments/transfers disabled. Provider receipts must prove test mode for the same order and amount.

The source workflows stay manual. Use reviewed source and **target staging / mode status** before authorised apply. The legacy policy workflow must not be dispatched until its replacement has passed review and CI. No database reset, db push, destructive seed or fixture tool is appropriate for a real merchant environment.

## Prepare the private evidence bundle

From the reviewed checkout, create a new absolute directory **outside the repository**, in a restricted evidence location:

```bash
npm run demo:prepare -- /absolute/private/location/new-rehearsal https://actual-isolated-staging-origin EXACT_40_CHARACTER_CANDIDATE_SHA
```

Replace all three arguments with actual values. The parent directory must already exist. The command makes `manifest.json`, `journey.json` and `README.md`; it does not contact the website or create a customer/order/payment. All evidence starts unverified. It refuses existing destinations, repository destinations and known Production origins. Directory mode is 0700; files are 0600. Do not commit the completed private bundle.

Full Section 17 is the default. `first-merchant-web` can be supplied as the fourth argument only for an explicitly reviewed reduced scope; its mandatory `pilot_scope_approval` remains unverified until actual founder approval is recorded. That scope excludes WhatsApp, voice, Afrikaans, isiZulu, controlled research and multi-merchant commerce. Preparing it does not approve those exclusions.

Record one pinned candidate and deployed SHA, actual staging origin, current provider mode and the same pseudonymous order/quote/receipt throughout. Never set merchant permission, inventory accuracy, payment success or fulfilled state from a template. Capture reviewed redacted artifacts under the bundle; originals with personal information or provider credentials stay in a more restricted store. Hash the actual redacted artifact with SHA-256, not a placeholder.

After the actual rehearsal, check current environment health and artifact integrity:

```bash
npm run demo:acceptance -- /absolute/private/location/new-rehearsal/manifest.json https://actual-isolated-staging-origin
```

Exit zero means **EVIDENCE_COMPLETE_REVIEW_REQUIRED**. It does not authenticate a provider export, independently certify TRL, approve reduced scope, permit live charges or authorise deployment.

## Three-minute video capture plan

The timings below are editing targets, not promised system response times. Record the complete journey and shorten only after it succeeds. Label elapsed-time cuts; retain the uninterrupted evidence master. Do not fabricate UI states, prices, stock, progress or transaction history.

| Edit window | Capture | Truthful narration / proof |
| --- | --- | --- |
| 0:00–0:15 | Approved NOWWW identity and actual customer text input | “One request. One intelligent plan. One actionable cart.” Then enter the curry request below |
| 0:15–0:45 | Noah's actual response, assumptions and merchant/product selections | Show the serving count, dietary evidence, real packs/prices and any unavailable item. Never narrate completeness while gaps remain |
| 0:45–1:10 | Customer edits quantity/substitution and reviews delivered total | Show actual item subtotal, fee and total; say what changed. Record explicit customer approval |
| 1:10–1:35 | Paystack hosted sandbox checkout followed by authoritative order status | Keep “Sandbox payment demonstration” visible. Hide card data, tokens, auth links and personal details; backend receipt must match the displayed amount |
| 1:35–2:05 | Merchant receives, accepts, prepares and marks the same order ready | Use the merchant's real role session. Preparation cuts show genuine elapsed time, not simulated instant fulfilment |
| 2:05–2:35 | General assignment, physical collection and customer handover | Show actual workflow and handover confirmation. Redact exact private locations, faces without consent and all secret codes |
| 2:35–2:55 | Completed customer order and restricted admin/finance review | Same order trace and matched provider/order/ledger amount. Show only redacted information and explain the dispatch model actually used |
| 2:55–3:00 | Approved lockup and accurate capability/scope caption | “Pilot rehearsal” or approved operational pilot wording, according to the evidence. No TRL 7 achieved caption before independent operational assessment |

Signature input: **“Noah, get me everything for a mutton curry for eight people.”** If required ingredients are unavailable, demonstrate the honest partial result and customer correction, then fix the catalogue for a complete signature rehearsal. Never rename a synthetic catalogue as merchant stock.

Optional WhatsApp/voice/language footage is recorded only after that actual channel passes its own grounded cart, confirmation and shared-order tests. Exclude unavailable footage and disclose the assessed scope; do not imply parity from a web recording.

## Recording and release checklist

Use consenting customer, merchant and General participants and separate authenticated sessions. Disable personal notification previews on recording devices. A trusted reviewer checks every public frame/audio track for tokens, auth URLs, card details, contact data, addresses, handover codes and unrelated orders. Privacy masking changes only disclosure, never the transaction result.

Store the uncut evidence master, redacted edited video, exact build/deployment identifiers, trace references, acceptance result and reviewer decisions separately. Export video only after the journey and privacy review pass. The current work produces tooling and this protocol; **no video or operational demonstration has been recorded**.

Pilot release additionally requires staffed support, permitted live merchant/provider operations, security disposition, measured recovery/performance and a concrete founder GO decision. A polished video cannot substitute for those gates.
