# Native tracking account and recovery isolation — 25 October 2026

Source base `2723c3888c290746b60a2bbc4cf7dff06553800d`; exact changed source hashes are in the current browser report. Final integrated commit is recorded by the lead's release report. This increment follows the native ride original-reference recovery work in the sibling evidence directory.

## Reproduced defect and implemented correction

Before editing `mobile/app/track.tsx`, the actual RN-web component rendered the old customer's private pickup and handover code when an earlier GET completed after switching the synthetic account. The reproduction failed in both light and dark themes (0/2 passed); the report/log and a synthetic before screenshot are retained. This is an executed component defect, not an inferred production incident.

Tracking now binds its displayed snapshot and every request to the authenticated account, booking reference, focus lifetime and revision. Account changes, blur and new booking references abort/retire work and clear private snapshots, codes, notices and action state. Late reads and mutations cannot restore data or navigate another account. Optional cancellation signals now propagate through native booking/cancellation/legacy collection API helpers; existing callers remain compatible. Same-owner token refresh does not repeat or retire an action. A temporary network failure retains only the still-current owner's snapshot and labels it stale; 401/403 clears private data and exposes sign-in guidance.

The same review found a functioning-server/native-UI contract gap for collection: the native UI hid the customer's handover code while offering self-completion, but the server rejects self-completion until the merchant has verified the handover. The UI now shows the paid collection code and store-verification guidance, without a self-completion POST. The server authorization/lifecycle contract is unchanged.

## Verification

- `node mobile/scripts/verify-tracking-browser.mjs`: 30/30 final controlled RN-web groups, 15 scenarios per theme. Cases cover retired delayed GET, immediately cleared loaded snapshot, blur/refocus, changed booking ID, late chat/code/cancellation replies, sign-out, offline-to-401 polling, collection verification guidance and same-owner token refresh. Four additional scenarios per theme verify cancelled x402 PAID/REFUNDED records, reviewed cancellation and merchant-delay copy: the test-token label stays visible and neither a card/bank refund nor an unrecorded return transfer is promised.
- `node mobile/scripts/verify-ride-browser.mjs`: 40/40 groups rerun after the shared native API changes.
- `node --import tsx --test tests/mobile-ride-recovery.mts tests/mobile-mutation-races.mts tests/mobile-request-races.mts tests/mobile-role-switch.mts tests/mobile-orders-and-alerts.mts`: 48/48 passed, zero failures/skips.
- Native TypeScript and targeted ESLint passed. `git diff --check` passed at verification.
- Final browser source manifests were checked unchanged after execution.

The initial expanded tracking run had 20/22 passing groups: the controlled HTTP fixture used `if(status)` and therefore never raised status `0` for the deliberately offline case. The fixture now explicitly distinguishes zero from an absent status. The two failing groups and their source hashes are preserved; application guards and assertions were retained. The initial 18-case account/focus suite had already passed before the two additional per-theme offline/collection cases were added.

## Evidence limits and next actions

Auth, HTTP, focus, routing and booking data in these browser tests are controlled; the actual component/API mapping/theme/fonts are rendered. No handset, genuine Supabase session, hosted role account, payment processor, actual collection or physical trip was verified by this harness. SecureStore's native branch is separately exercised with a controlled keystore in the six new ride-recovery unit cases; that does not prove a phone's keystore.

The server source contract was reviewed: `/api/bookings/[id]` uses verified native bearer identity, rejects anonymous requests with 401 and cross-owner/unassigned access with 404; native recovery accepts only the original `trip_<quoteId>` RIDE with a recognized lifecycle state. These source facts are not newly executed hosted-auth acceptance.

Persistently missing original ride references remain blocked pending support investigation. A 404 is not a durable rejection of an in-flight booking write; no unaudited local clear/replacement action was added. See the sibling native ride runbook for the exact support boundary. The independent review also identified adjacent native checkout account-isolation work, which is owned separately by the lead; this report does not claim full-client isolation.

## Provider-specific financial truthfulness follow-up

Independent review found that the legacy bank/card refund strings were also used for x402 test-token records. Native tracking now uses the shared `lib/payment-refund-copy.ts` helper and a persistent test-crypto label. Legacy Stripe/Paystack wording remains unchanged. The first provider-copy run passed 28/30 groups; the REFUNDED helper branch did not yet explicitly state review/no confirmed return transfer. The shared helper was corrected, the failing report/log were preserved, and all 30 groups passed on rerun. No assertion was removed. The earlier 22-group report is retained as `browser-report-before-provider-copy.json`.

The final native ride 40-group report was also rerun against the final shared API fields. Native API/type changes from the separately owned checkout work are included in that source hash; the checkout workflow itself has separate acceptance evidence.
