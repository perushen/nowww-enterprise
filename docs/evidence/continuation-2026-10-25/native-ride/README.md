# Native ride original-reference recovery — 25 October 2026

Source base: `2723c3888c290746b60a2bbc4cf7dff06553800d`, with the uncommitted native changes identified by `browser-report.json` source hashes. This is current local evidence, not the historical 20 October acceptance. The lead's final release record must name the integrated commit.

The native quote DTO now retains `quote.id`. Confirmation saves an owner-scoped, opaque reference before sending the POST. Signed tokens, addresses and approval are not persisted. Unknown outcomes and restored markers permit only an authenticated original-reference GET, never an automatic confirmation retry. Missing/corrupt/unavailable storage blocks the consequential action. Explicit typed rejection permits a new fare and fresh review. Storage operations remain serialized even if their caller's deadline expires; read-back checks reject silently lost writes/deletes.

## Executed checks

- `node mobile/scripts/verify-ride-browser.mjs`: 40/40 controlled RN-web component groups, 20 per light/dark theme, zero failures. Five source hashes checked unchanged after completion.
- `node --import tsx --test tests/mobile-ride-recovery.mts tests/mobile-mutation-races.mts tests/mobile-request-races.mts`: 36/36 passed, zero failures/skips. Six new cases exercise the native SecureStore branch with a controlled keystore; 27 existing mutation-cancellation and three existing request-deadline cases remain passing.
- `npm run typecheck:mobile`: passed.
- Targeted ESLint on the five changed implementation/test files: passed.
- `git diff --check`: passed at verification time.

The first new browser run had 34/36 passing groups. Both failures were the typed-rejection fixture importing a second, real `ApiError` class instead of the mocked HTTP class. The fixture now canonicalizes both request-module import paths to one controlled module. The initial failing report is preserved in `first-browser-failure.json`; production error handling/assertions were not weakened. Two additional storage/reference cases increased the final run to 40 groups.

## Boundary and contract review

Browser tests use the actual ride component and API mapping with controlled session, routing, HTTP and geocoding. They exercise route editing, stale replies, explicit review, original-reference-only recovery, 404/offline/403/wrong-reference responses, expired-quote reload, storage errors, missing quote IDs, account changes and late mutation/read responses. They do not prove a real phone, native geocoding, real Supabase authentication, hosted schema or payment acceptance.

The server source contract was separately inspected: `resolveIdentity` verifies native bearer tokens against Supabase and requires a confirmed email/known local profile. `app/api/bookings/[id]/route.ts` rejects anonymous users with 401 and unrelated/unassigned users with 404. The original deterministic transport booking ID is `trip_${quote.id}`. The native recovery adapter accepts only that exact ID, type RIDE and a recognized lifecycle state. A successful GET navigates to tracking, where paid/cancelled/completed status is authoritative; it never itself pays or dispatches a ride. This is source review, not a newly executed authenticated hosted-role test.

Same-account token-refresh races and restored paid/cancelled/wrong-type/wrong-state variants were not separately executed. The adjacent native tracking account/focus gap was subsequently reproduced and fixed in this same continuation; its separate 22-group evidence is in [native tracking](../native-tracking/README.md). The ride component tests alone do not establish tracking-screen isolation. The final 40-group report was rerun after the shared native API signal/comment changes; the earlier report is retained as `browser-report-before-tracking.json`. A broader 48-case native regression also passed; see the tracking log.

## Support resolution for a persistently missing original

1. Customer signs in to the original account and selects **Check original ride** or **Open your orders**. A different account cannot adopt this marker.
2. An authorized operator inspects the exact `trip_<quoteId>` booking and relevant request/creation logs. If it exists, resolve its actual status/payment/fulfilment through existing authorized operations; the customer's next successful original GET clears only that exact local marker and opens tracking.
3. A 404 alone does not establish that a timed-out write cannot still commit. There is no new unaudited "clear pending" button or automatic replacement booking.
4. If the record remains absent, escalate the exact original reference to engineering/operator support. This increment does not add a durable, audited server-side "definitively not created" resolution contract. Until that exists, the safe client remains blocked rather than risk a second ride. This operational limitation is explicit; it is not paid-pilot completion evidence.

## Official documentation read

Expo SDK 57 SecureStore documentation was retrieved successfully from https://docs.expo.dev/versions/v57.0.0/sdk/securestore/ before implementation. The reviewed API supplies get/set/delete async operations, Android Keystore/iOS Keychain storage, `WHEN_UNLOCKED_THIS_DEVICE_ONLY` accessibility and platform-error handling. Browser coverage controls those boundaries; physical-device acceptance remains outstanding.
