# Native checkout account and payment recovery

25 October 2026 SAST. Baseline source `2723c3888c290746b60a2bbc4cf7dff06553800d`, plus the working-tree paths named in the final report. Lead integration owns the final commit.

The first actual-source RN-web harness reproduced late old-account checkout navigation, retained private order state, old-booking handoff on route changes, and missing original-payment/redirect checks. The original 12 scenarios in both themes produced **4 passed / 20 failed**. Both raw log and report are retained; some failures identify newly required controls absent from the baseline rather than a live provider exploit.

After a money-display follow-up, the final 26 scenarios in both themes produced **52 passed / zero failed/skipped** with all five source hashes unchanged from before bundling through completion. They exercise identity changes before and after reads, delayed checkout replies, blur/unmount, booking changes, sticky unknown initialization, provider ownership unavailable, redirect-host and HTTPS rejection, 403 state retirement, correct explicit external handoff, paid-state reads, response-ID mismatch, unsupported provider refusal, empty payment methods, app resume, delayed provider verification and same-account token refresh, integer credit/due display, malformed/fractional money, credit exceeding total, legacy total-only labeling, fully credited orders, missing credit and unsupported currency.

The implementation subscribes to identity and foreground events, clears scoped presentation before reads, bounds native session/provider waits, refuses stale completions, preserves the original booking and requires a status check after uncertain initialization. GET verification can reconcile an already-owned settlement, but does not open a new provider checkout. Exact provider HTTPS hosts are enforced using the existing shared pure helper. An existing x402-owned order cannot fall through to native Stripe/Paystack initialization.

The monetary follow-up distinguishes **Order total**, **Credit applied** and **Amount due** from validated server integer fields (R100.00 − R20.00 = R80.00). Provider pricing is unchanged; the POST still contains only bookingId. A legacy float remains explicitly the order total, without an invented amount-due figure. Incomplete/malformed snapshots block payment and ask for status refresh. A zero amount due cannot open another charge. Original 36-case and intermediate financial reports are retained with their original source hashes.

Commands (run in the connected cloud):

```sh
source /workspace/.nowww-cloud/env.sh
npm run typecheck:mobile
npx --no-install eslint mobile/app/checkout.tsx mobile/scripts/verify-checkout-recovery.mjs
node mobile/scripts/verify-checkout-recovery.mjs
```

Evidence boundaries: actual screen/API-adapter source with React Native Web, controlled session/HTTP/Linking and native lifecycle signals in Chromium. This is not a handset, real browser payment/return, authenticated hosted account, provider or bank-settlement acceptance. App chrome and bundled font loading are outside this isolated surface. Account and server ownership still require staging/device acceptance. The backend remains responsible for original-provider idempotency across app process restarts; no secret, card data or provider token is persisted by this screen.

## Next acceptance

Install the exact integrated native build on an approved test phone, use isolated role accounts and approved sandbox checkout, switch accounts while requests are slow, background/foreground the app after external checkout, lose connectivity during initialization, and verify a single original provider attempt and correct server receipt. No production charge is authorized by this packet.
