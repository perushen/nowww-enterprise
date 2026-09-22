# nowww.co.za — from here to live

A prompt for taking this platform from where it is to real merchants, real
Generals, real rides and deliveries, and customers who would use it twice.

Paste it whole into a new session. Read `docs/BUILD_PROMPT.md` first: it holds
the team, the hard rules, the verification contract and the traps in this
repository. **This document does not repeat them. It adds the go-live picture.**

Everything asserted here was established by reading the code on `main` at the
time of writing, not inferred. Where something is a legal or commercial question
rather than a code one, it is marked **To validate** and must stay marked until
somebody qualified has answered it.

---

## 1. The three things that stop this going live

Not a backlog. These are the ones where "launch" is not a matter of polish.

### 1.1 Money comes in. Nothing goes out.

`LedgerAccount` is `CUSTOMER | MERCHANT | DRIVER | PLATFORM`, and
`verify:lifecycle` proves both journeys balance to zero — the merchant is
recorded as owed for the goods, the General as owed for the delivery, the
platform's take recorded separately.

**Nothing pays any of them.** Searched: no `payout`, `disburse`, `bankAccount`,
`accountNumber`, `branchCode` or `iban` anywhere in `prisma/schema.prisma`.
Neither `Vendor` nor `Driver` carries a single banking field. There is no code
that transfers money out.

So today the platform can take a customer's card, record precisely who is owed
what, and has no way to settle it. A merchant who trades for a week has an
accurate balance and no money.

This is the first thing to build, and it is the one that most needs the owner in
the room: it decides the payout rail (Paystack Transfers? manual EFT against an
exported statement? a scheduled batch?), the cadence, who bears the fee, what
happens to a refund after a payout, and what KYC the recipient must pass.
**To validate:** FICA obligations on paying out to merchants and drivers, and
whether that makes nowww a payment intermediary under SA law.

### 1.2 Nobody is verified. There is nothing to verify them with.

`DRIVER_DOC_CHECKLIST` is `id`, `license`, `registration`, `photo`, `pdp`.
`MERCHANT_DOC_CHECKLIST` is `cipc`, `id`, `bank`, `liquor`. Both render as
**checkboxes**. `docs` is `Record<string, boolean>`.

There is **no file upload anywhere in this codebase**: no `type="file"`, no
`FormData`, no `multipart`. Nothing is collected, so nothing is stored, so
nothing can be checked.

`register` files the ticks under `User.address.onboarding.declarations` and
comments, correctly, that "Supplied checklists are declarations, never approval
or identity verification."

It is worse than it looks. `app/api/admin/approvals/route.ts` selects
`businessName`, `services`, `approvalStatus`, `approvalNote`, the user's name,
email and phone, and a product count. **It does not select the declarations.**
So the operator approving a driver to carry passengers cannot see even the
tick-boxes, let alone a licence.

A human is clicking Approve with nothing in front of them. That is the state to
fix before a stranger gets into a stranger's car.

**To validate**, and not by an engineer: whether e-hailing in the pilot area
requires an operating licence per vehicle and a Professional Driving Permit per
driver under the National Land Transport Act; what a merchant needs to sell
alcohol; and what POPIA requires of storing ID documents, which are special
personal information.

### 1.3 A vehicle is one free-text string

Driver onboarding collects make, model, year, **plate** and colour. The `Driver`
model has `vehicle String` and `rideProduct String`. The plate is not stored as
its own field.

So a rider cannot be shown the registration of the car arriving, an operator
cannot search by plate after an incident, and nothing can be cross-checked
against a licence disc. For a ride-hailing product this is the identity of the
thing the customer is getting into.

---

## 2. Onboarding, end to end, as it actually runs

Walk it before changing it. The flows are
`components/onboarding/{driver,merchant,customer}-onboarding.tsx` — 406, 440 and
345 lines — behind ten-line pages at `app/onboard/*`.

**Driver:** `Why drive → You → Vehicle → Documents → Finish`. Step 1 takes the
password; the account is created at the end via `POST /api/auth/register` with
`role: "DRIVER"`. That creates the `User` and upserts a `Driver` with
`approvalStatus: SUBMITTED`, `status: OFFLINE`.

**Merchant:** same shape, `role: "VENDOR"`, upserts a `Vendor` with
`approvalStatus: SUBMITTED`.

**Re-submission is handled properly and must stay that way.** If an approved
actor changes what they are approved for — a merchant's services, a driver's
vehicle or category — `register` returns them to `SUBMITTED` with
`approvalNote: "Onboarding details changed after approval. Re-review required."`
and a driver is forced `OFFLINE`. A `BUSY` driver is refused outright. Do not
regress this.

### What to fix in these flows

1. **Collect the documents.** A real upload, stored somewhere with access
   control, referenced from the approval queue. Supabase Storage is already a
   dependency. Bucket policies must be private by default, and the upload path
   must not become a way to enumerate other people's documents.
2. **Show the operator what they are approving.** The approvals query must
   select what was submitted, render it, and record who approved and on what
   basis. `approvedById` already exists; use it.
3. **Structure the vehicle.** Plate, make, model, year, colour as fields, with
   the plate normalised and indexed.
4. **Bank details**, once §1.1 has a decided shape. Treat them as sensitive:
   never in a list response, never in a log, POPIA applies.
5. **Tell people where they are.** A submitted merchant currently gets no
   status page, no estimate, no email. Most drop-off in onboarding is silence
   after submission, not friction during it.
6. **Make the checklists honest.** Until documents are really collected, no
   screen may imply a driver is "verified". The word is a claim.

---

## 3. The journeys that must work on the day

For each, walk it as the person, on a phone, with the network you would actually
have in the pilot area.

**A merchant, from nothing to paid.** Signs up → submitted → approved → adds
products with real prices → appears in Explore → receives an order → accepts it
→ prepares → hands to a General → is recorded as owed → **is paid**. The last
step does not exist yet.

**A General, from nothing to paid.** Signs up → submitted → approved → goes
online with a fresh GPS fix → is offered a job within the pilot radius → claims
it → collects with a pickup code → delivers with an OTP → is recorded as owed →
**is paid**. Same gap.

**A customer, twice.** Orders, tracks, receives, is charged once, and comes
back. The second trip is the product; the first is a demo.

Existing proof to build on rather than duplicate: `verify:lifecycle` walks both
journeys through the real dispatch and ledger functions and asserts the books
balance to zero. Extend it as these gaps close — a journey that ends with
"recorded as owed" should end with "paid" once that exists.

---

## 4. Queue, classified

**A — a real customer cannot be served without these**
- Payouts to merchants and Generals (§1.1). Needs the owner.
- Document capture and an approval queue that shows them (§1.2).
- Structured vehicle identity, plate first (§1.3).
- Payments configured in production. `/api/health` currently reports
  `paystack: false`, `paymentsConfigured: false`, `paymentMode: "unset"`,
  `readinessStatus: "NOT_VERIFIED"`. Owner's task; do not touch the credentials.
- Somebody must watch the ride request render in a browser. No test in this
  repository has ever rendered a map, and `/ride` is entirely client-rendered —
  `useSearchParams()` pushes the whole subtree client-side, so fetching the HTML
  returns only the Suspense fallback. Only a real browser can confirm it.

**B — enterprise readiness**
- `is_admin()` and `my_role()` are callable by `anon` on the live Supabase
  project. Confirmed by a dispatched `status` run. Low impact today, because
  `auth.uid()` is null for an anonymous caller, so both return nothing useful.
  Fixed by dispatching `supabase-policies.yml` with `mode=apply`.
- 24 of 31 body-reading routes still lack `readJsonObject`/`only`. Money and
  abuse surfaces are done. `admin/*` next: it mutates approvals, payments and
  rewards.
- `/api/agent/confirm` has no rate limit at all.
- `OPERATOR` role separation. `ADMIN` currently holds driver job actions, so
  there is no way to give someone dispatch duties without giving them
  everything.
- Merchant and General status pages after submission.
- The route cache is per-process, so every miss is a billed Mapbox call.
- Next reports the `middleware` convention deprecated in favour of `proxy`.
- `observed()` on the remaining routes; 9 of 57 are adopted.

**C — worth doing, not now**
- Webhook-level Paystack replay suppression.
- Driver location history for dispute evidence.
- `agent/order`: a budget of `R0` is falsy, so the filter is skipped entirely.

**D — not without the owner, and where noted, counsel**
- Anything that states or implies a driver, vehicle or merchant is *verified*.
- Surge, demand pricing, or a per-tier ETA. See `docs/BUILD_PROMPT.md` §6: the
  numbers behind these do not exist, and a tripwire keeps them out of
  `components/`.
- Storing ID documents, and how long. POPIA.
- Any claim about licensing, insurance, partnerships or certification.

---

## 5. How to work this

Follow `docs/BUILD_PROMPT.md` §10 — twelve points per recommendation — and §11's
working rules. Three things matter more than usual here:

**Walk it before you change it.** These flows have been built carefully and
carry decisions that look like bugs until you see why: re-review on change, the
`BUSY` driver refusal, proposal-only storefronts that cannot take a payment.
Read the comment before you assume.

**Never let the screen claim more than the data supports.** This is the rule
that has already prevented two fabrications on the ride screen. "Verified",
"approved", "licensed", "insured", a rating, an ETA — each is a claim, and each
needs something real behind it or must not appear.

**Say what you have not seen.** Three things in this repository have never been
observed working: the ride request in a browser, a payout, and a document
reaching an approver. Two of those do not exist yet. Report that plainly rather
than reporting a passing suite as a working product.
