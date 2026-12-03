# Candidate review — 19 October 2026

These are captured screens of the local compiled candidate build `jk_2Owv2KmcdCv4vO9peY`. Baseline build: `n75PClLzyMyJRTplXBo6I`. Identity, quote/payment responses and provider failures are controlled; these images do not show hosted authentication, genuine payments, physical trips or actual merchant acceptance. FreshStop is an intended pilot, not a confirmed partner.

| Review | Before | Candidate |
| --- | --- | --- |
| Narrow ride form, light | [320px](before-ride-320-light.png) | [320px](after-ride-320-light.png) |
| Checkout-provider error, light | [390px](before-checkout-390-light.png) | [390px](after-checkout-390-light.png) |
| Ride, dark | Baseline findings in the audit | [390px](after-ride-390-dark.png) |
| Unknown confirmation after reload | Baseline had no durable original-order recovery | [390px dark](after-unknown-order-390-dark.png) |
| Ride, desktop | Baseline findings in the audit | [1280px light](after-ride-1280-light.png) |

At 320px, document width changes from 331px to 320px. All five ride choices remain; optional destination directions use a native disclosure. Checkout retries keep the same booking, while uncertain confirmation requires owner-scoped recovery before another confirmation. Bottom navigation appears over content in full-page screenshots; keyboard-focus checks separately confirm the fare button scrolls above it.

The [audit](../../PILOT_EXPERIENCE_AUDIT.md), [test report](../../PILOT_TEST_REPORT.md) and [readiness decision](../../PILOT_RELEASE_READINESS.md) retain remaining findings and acceptance limits. No substantial redesign or production publication occurred. The image [manifest](manifest.json) records source paths and hashes.
