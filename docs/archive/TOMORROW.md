# The morning list

Written the night of 2026-09-21, for whoever picks this up next — most likely
the owner, on a phone, without the context of the session that wrote it.

Everything here is blocked on a credential or a dashboard. None of it is code.
The code is merged, green, and does not need touching to do any of this.

---

## 1. Fix PAYSTACK_SECRET_KEY in Vercel  (5 minutes, unblocks everything)

**The symptom.** `https://nowww.co.za/api/health` says:

```
paymentMode:     unset
missingOptional: []        <- the variable IS set
```

**What that combination means.** `missingOptional` being empty proves the
variable exists and is non-empty. `paymentMode: unset` comes from this:

```ts
if (key?.startsWith("sk_test_")) return "test";
if (key?.startsWith("sk_live_")) return "live";
return "unset";
```

So the value is present and does **not** begin `sk_`. The two candidates are a
public key (`pk_test_…`) pasted in place of the secret one, and a value pasted
with surrounding quotes. Whitespace is not a candidate — the code trims.

**The fix.** Vercel → the project (not a deployment) → Settings → Environment
Variables → edit `PAYSTACK_SECRET_KEY`. The value comes from Paystack →
Settings → API Keys → **Secret Key**, and begins `sk_`. Then **redeploy** —
Vercel does not apply variables to deployments that already exist.

**If the Settings tab will not appear on a phone:** open the project, then type
`/settings/environment-variables` onto the end of the URL you are already on.
No navigating, and no need to know the team slug.

**Confirm:** reload `/api/health`. `paymentMode` should read `test`.

## 2. The webhook, which becomes the next blocker the moment step 1 lands

It is dormant right now only because payments are unconfigured. Order matters:

1. Paystack → Settings → API Keys & Webhooks → set the webhook URL to
   `https://nowww.co.za/api/webhooks/paystack`
2. **Then** add `PAYSTACK_WEBHOOK_CONFIGURED=true` in Vercel → redeploy.

Do not set that flag before the webhook exists. Nothing can verify it; it is an
assertion that you have done it. Setting it early silences a real check, and
what that check is asking is whether a paid order ever gets confirmed.

**Confirm:** `/api/health` → `ready: true`, `blocking: []`. With a test key
there will be one advisory line saying no real money moves. That is correct.

## 3. Run the charge-path smoke  (needs neither of the above)

https://github.com/perushen/nowww-enterprise/actions/workflows/smoke-payment.yml

→ Run workflow → type `initialise a test transaction`.

The secret is already installed as `PAYSTACK_TEST_SECRET_KEY`. If the wrong key
went into GitHub too, the workflow says so in as many words rather than failing
obscurely.

This does not touch Vercel and can be run first. It is the only thing that has
ever asked Paystack whether the charge path works.

**The assertion to watch** is the amount: it sends 1234 and requires Paystack to
hold 1234. If that fails, the provider is holding R1 234,00 for something priced
R12,34, and nothing else in this repository would catch it.

## 4. Customer login: the magic link that fails after arriving

Two Supabase email templates need one line changed each, and missing one of
them leaves half the customers broken. Full diagnosis, the exact replacement
links, and how to confirm it: **docs/CUSTOMER_LOGIN.md**.

Short version: magic links use PKCE, which stores a verifier in the browser
that requested the link, so opening it inside a mail app's webview fails. The
token_hash flow has no browser state. The code already supports it.

## 5. Roll the test secret key

It was pasted into a chat transcript on the 21st. Nothing real is at risk — it
is a test key — but replace it anyway: Paystack → Settings → API Keys →
Generate New Secret Key. Then update it in both places (Vercel, and the GitHub
Actions secret).

---

## Not blocked, and worth doing before a real driver sees it

**Document upload has never run against real Supabase Storage.** The policies
are verified against real PostgreSQL by `verify:rls`, including that one
applicant cannot read another's document. The *path* has not been exercised.
`npm run smoke:documents` does it against production using an account you
already own; see docs/OPS.md for what it needs.

**Whether Paystack has enabled Transfers for this ZA account is unconfirmed.**
Until it is, `PAYSTACK_TRANSFERS_ENABLED` stays unset and payouts are recorded
by hand, which works and is proven end to end. Automated transfers are a
convenience, not a launch blocker.

**`pilot:ready` needs a running app.** It writes mock data, so it must never be
pointed at production. Run it against a local dev server.

---

## What is already done, so nobody redoes it

All three money paths now refuse to act on an ambiguous provider failure:

| path | direction | state |
| --- | --- | --- |
| `createPaystackCheckout` | money in | was already correct; retries reuse the persisted reference |
| `requestPaystackRefund` | money back | was already correct; an uncertain POST is queried, never repeated |
| the payout route | money out | **fixed on the 21st** — it used to assume a lost reply meant nothing was sent |

The payout path was the odd one out. A 15-second timeout, a 502 and a flat
refusal all arrived looking identical, and it recorded all three as "the money
did not move" — which freed the balance, released the one-at-a-time guard, and
let a retry go out under a **new** reference that the provider's de-duplication
had never seen. Two payments, one record.

Also on the 21st: at most one payment in flight per party is now enforced by a
unique index rather than by a check-then-act read; the recovery sweep now asks
about held payouts that have no transfer code, which were previously the only
rows it never checked; and the Release button asks Paystack before freeing
money, refusing only when the provider confirms the money has already gone.

**Also: the recovery sweep has never actually run.** 79 GitHub Actions runs,
all green, all exiting immediately on two unset repository secrets
(`NOWWW_APP_URL`, `NOWWW_CRON_SECRET`), while health reported it configured
because that read a different secret in Vercel. Each sweep now leaves a receipt
and health reports how long it has been. Set those two secrets, or lapsed
offers, stuck dispatch, failed refunds and held payouts are only recovered by
the daily Vercel backstop.

**And cancelling an order no longer makes its money payable.** Allocations are
posted when money arrives, so a paid order that is cancelled still carries the
merchant's goods value, and its reversal is only written when a refund
processes. The balance treated every non-in-progress state as settled, so
cancelling an order did not hold its money -- it released it. Measured: R0 ready
before the cancellation, R150 after. Both cancellation paths request a refund
whenever the booking is PAID, so there is no case where this was correct.

## The shape both faults shared, for whoever reads this next

Each was a state assumed to be settled that was not: a lost reply read as a
definite refusal, and a cancelled order read as a finished one. Both released
money that should have been held, and neither was reachable by any test that
existed, because in isolation each line looked right -- the fault was in what
the code assumed about a state it never checked.

Everything else was swept for the same shape and came back clean. The charge
path, the refund path and driver dispatch all use an atomic conditional claim
and all refuse to act on an ambiguous provider answer; the ledger is idempotent
on a globally unique reference, and its zero-sum invariant is asserted in nine
places across the verification scripts. The payout module was the one place
that had drifted from the conventions the rest of the codebase keeps.

829 tests, 205 database-backed checks, CI green. #7 is merged; the
cancellation fix is on the branch after it.
