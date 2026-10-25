# Paid-pilot release readiness

## Current decision — 25 October 2026 SAST

**Development review candidate; full paid pilot remains BLOCKED.** Review the [current preview](previews/continuation-2026-10-25/README.md) and [evidence](evidence/continuation-2026-10-25/README.md). The new x402 path is explicitly testnet-only and cannot be activated for mainnet by adding a token. Payfast status is founder-reported **pending**; Peach is blocked. Cards, Apple Pay, Google Pay and real crypto/ZAR settlement are not separately accepted.

The cloud workspace now connects. Vercel/Supabase management reads succeed with the supplied bindings; A direct Python Expo GraphQL request returned 403, but the official installed Expo CLI identity lookup subsequently succeeded; do not request a duplicate token from the earlier request alone. Existing Free `nowww-staging` has now been resumed without plan/add-on changes and is ACTIVE_HEALTHY. Initial read-only inspection found empty application/auth/storage state. The later isolated preview now has41 canonical Prisma migrations with matching remote checksums, canonical Supabase001–005 policies, restricted database ownership, stage Auth callbacks and actual runtime health200/dbup. Signed-in role/device/channel/payment journeys remain unverified. Current production observations show stale recovery/push and no operations heartbeat; recent worker runs are **SKIPPED**, while the dated 22 October failure separately showed token mismatch. Preserve an intentional stop until its owner confirms the operating decision.

No production migration/publication, live payment, refund transfer or physical service was performed. [Remaining engineering and acceptance gates](ENTERPRISE_GAP_REGISTER.md) are retained explicitly. Earlier dated snapshots below do not establish today's operational readiness.

---

20 October 2026: [service-intake preview](previews/service-intake-controls/README.md) and [current verification packet](evidence/service-intake-controls/verification-summary.json) cover the new control-aware increment. Migration40, authenticated hosted operator/role acceptance, actual reviewed operating decisions and production authorization remain release gates. Full paid-pilot status remains BLOCKED. Today’s read-only health/Actions check still shows stale recovery, no operations heartbeat, stale push/zero active devices and operations/push401 token_mismatch; no worker was invoked or binding changed.


**Full requested paid pilot: BLOCKED.** FreshStop is intended, not a signed/operational branch. Payfast registration succeeded; activation and verification approval are unconfirmed; Peach onboarding is externally blocked according to the founder's directive; a separate approved crypto route is unconfirmed. Cards, Apple Pay, Google Pay and crypto have not been separately accepted. No partial-method or narrower-service exception has been approved.

**Engineering increment:** local implementation/control verification is reported only for the exact source and boundaries in [test report](PILOT_TEST_REPORT.md). Provider-owned recovery, merchant delivery geography, linked-account WhatsApp tracking, truthful worker supervision and narrow mobile/error-state corrections do not complete every requirement of the platform.

**Demo:** local review screenshots/controlled component journeys are available. A full “DEMO READY” four-minute story is not established: authentic sandbox method outcomes, official WhatsApp originating journeys and actual role/participant acceptance remain missing. No completed video or physical trip/handover/settlement is claimed.

Blocking conditions: recurring operations/push authentication; agreed merchant/participant and commercial/service limits; approved account/funds flow and each payment method; hosted auth/storage/database permissions; physical supported phones and background/network/GPS acceptance; reviewed merchant operating-policy activation and acceptance, ordinary WhatsApp role/support/ride/voice execution and actual hosted/operator acceptance of the new service-specific controls. Broader Noah research/voice and flight execution remain separately evidenced capabilities, not advertised booking authority.

A permitted label after all source checks pass is “implementation verified” **for the listed increment only**, with external acceptance blocked. “PAID PILOT READY FOR APPROVED SCOPE” requires every applicable gate in [evidence register](PILOT_EVIDENCE_REGISTER.md), actual authorized real-money/operational evidence, exact services/channels/clients/geography/hours/capacity and named monitoring/stop/rollback owners. No arbitrary TRL or enterprise-readiness declaration.

Next owner actions and exact links are in [FOUNDER_ACTIONS.md](FOUNDER_ACTIONS.md). Review the concrete candidate previews and release packet before any visual/production/provider/live-money approval. This written directive authorized engineering, not account agreements, outreach, spending, deployment or charges.

Review the [mobile/desktop light/dark previews](previews/paid-pilot/README.md) and [current verification packet](evidence/paid-pilot/verification-summary.json). This candidate includes the overlapping work in PR #52; integrate the selected superset once, after review, rather than merging overlapping branches independently.

Current merchant-controls continuation: private settings, quote/confirmation admission, storefront visibility and owner/operator screens are implemented. Use [operations](PILOT_OPERATIONS.md) for staged configuration and [current evidence](evidence/merchant-operating-controls/verification-summary.json) for executed checks. Ride/parcel/global and independent merchant fulfilment stops are now implemented in the service-intake continuation; ordinary WhatsApp role/voice/support parity remains unfinished. No policy values, hosted migration, live merchant or production flag were activated.
