# NOWWW pilot build checkpoint — 19 September 2026

Status: IMPLEMENTATION IN PROGRESS; NOT CLEARED FOR LIVE PILOT.
Founder works strictly from mobile and cannot execute laptop tasks. Agents must perform implementation and validation, and request only the missing secure connection/configuration.

Source: uploaded nowww-enterprise-main.zip. Local Git baseline initialized from that snapshot; its commit is not the upstream GitHub commit. Remote writes and deployment remain unavailable. Reconcile with upstream before publishing; do not overwrite newer work.

## Implemented this checkpoint
- Isolated unsupported WebGL / Mapbox constructor failures; retained written pickup/destination fallback.
- Connected the explicit push enable control to service worker registration, browser subscription and authenticated device persistence. Permission denial leaves the inbox usable.
- Preserved the push worker during legacy cache recovery.
- Revoked/unsubscribed this browser before navbar/portal logout.
- Replaced batch notification time-window lookup with exact generated row IDs.
- Added authenticated /api/cron/push and a one-minute cron declaration, separate from the daily recovery sweep.
- Added delivery leases to prevent overlapping workers claiming the same pending send.
- Abandoned queued sends for revoked devices or changed account ownership.
- Restricted web-push endpoints to known providers and disabled redirects to prevent arbitrary server requests.
- Kept notification click navigation same-origin; hid notification bodies on browser lock screens.

## Verification
- Baseline: 340 existing tests passed.
- Current: 349 tests passed, including new map failure, browser subscription, revocation, account reassignment, overlapping worker and endpoint rejection tests.
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npm run build`: compiled successfully and passed build TypeScript; page-data collection blocked by absent DATABASE_URL. Full build NOT passed.
- Test runner used: `node --import tsx --test tests/*.mts` because the tsx CLI IPC socket is prohibited by this runtime.
- No live payments, dispatch, migrations, merchant notifications or deployments performed.
- Tests use isolated fixtures/mocks; they do not demonstrate production connectivity or device receipt.

## Launch-critical remaining work
1. Connect upstream repository with write access; reconcile this patch against current main in a branch.
2. Supply an isolated staging environment through secure configuration: database, Supabase, payment sandbox, maps, VAPID keys and cron secret. Never paste secrets in chat.
3. Verify database migrations and approved merchant/driver records, then run customer → merchant → collection/delivery and customer → ride → completion journeys with authenticated accounts.
4. Verify push on actual supported pilot phones, background/closed-tab states, user switching, denied permission and device removal.
5. Confirm the hosting plan supports minute-level cron and the route duration. If unsupported, configure an authorized external scheduler. A daily worker is insufficient for ride/job alerts.
6. Measure queue capacity: current dedicated tick processes up to 10 deliveries per minute, sequentially, with 10-second provider timeouts. Do not claim national scale; size the worker for the cohort.
7. Audit every dashboard action against database state and role/tenant isolation using staging UAT. Dashboard routes exist; they were not fully validated interactively in this checkpoint.
8. Validate provider registration, operational staffing, service areas, stock, fees, refund handling and ride operating requirements with the founder/operator.

Next three engineering actions: reconcile upstream; provision isolated staging; run authenticated commerce and ride E2E with device push evidence.

## Important residual risks
- Minute cron still introduces latency; queued ride offers can expire before notification. Driver in-app polling remains essential. Measure and add immediate durable event processing before relying on push for dispatch.
- Browser wake-up push fetches the latest inbox item, not a per-event payload, and can collapse intermediate notifications. The inbox is authoritative.
- Expo acceptance is not proof of device receipt; receipt tracking/device UAT still required.
- Existing queue recovery and database health must be exercised against real PostgreSQL.
- Existing pilot-ready script uses fixture/demo paths and must not be used alone as production launch certification.
- UI identity preserved; no claim of full enterprise readiness or completed native mobile validation.
