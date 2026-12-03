# Pilot experience audit — 19 October 2026

## Service-intake review — 20 October 2026

New operator feature, source base `0f57d5116ea79c85a2a759acc34cc26be0430a48`, build `KJkrxtyoJqWJD82MMV-3q`: [selected mobile/desktop light/dark previews](previews/service-intake-controls/README.md). No equivalent service-intake page existed in the base; no fabricated before-screen is presented. The current page puts the selected reasoned decision before the five-switch summary, uses stable labels and44px or larger sampled actions, and distinguishes effective global stop from individually enabled switches.24 component browser groups passed after the cookie-admin compatibility correction. Operator identity, Next navigation and HTTP remain controlled; the actual protected local route returned503 without authentication.

The storefront preserves the selected delivery/collection mode and basket on scoped/global pause or unavailable reads. It offers the alternative explicitly and bounds refresh reads to15seconds; known pause or unknown freshness disables new additions/review. Final full browser reports identify the current build and source; none proves hosted stock/payment/driver availability or physical phone accessibility. No full paid-pilot video or formal accessibility certification is claimed.


## Merchant operating-controls continuation

Current baseline is `fc1acff`, compiled build `jk_2Owv2KmcdCv4vO9peY`; final controls build is `ldqbv22dtYuwLAtIwvgMG`. [Before/after preview](previews/merchant-operating-controls/README.md) and [current packet](evidence/merchant-operating-controls/verification-summary.json) distinguish compiled merchant screens from operator source-component captures. All people and operating values are synthetic, not an agreed FreshStop policy.

At390px the existing paid-order action remains at documentY542, before the new controls atY642 and metrics atY1585. It stays enabled while new orders are paused. Thirty-two component and eight compiled groups passed both themes and320/390/430/1280 widths, including explicit read recovery after an uncertain mutation, stale revisions, role/target changes and refusal to fabricate availability on malformed reads. No automatic mutation retry is sent. Public storefront checks separately cover known closed/capacity states and explicitly unverified legacy policy.

Approval, policy and accepting-orders remain separate. A merchant cannot approve itself or change operator policy. No invented hours, capacity or live provider badges were inserted to make the demo look complete. Real-phone/screen-reader acceptance, actual hosted operator authentication and full official-channel/payment story remain open.

## Previous increment — historical baseline and measured corrections

Fresh baseline: application commit `1f83006`, production local Next build `n75PClLzyMyJRTplXBo6I`, loopback port 3030. Browser captures are from this build, not historical screenshots. The application worktree has subsequent engineering edits; those edits were not compiled into these baseline screens.

## Evidence boundaries

- Public home, ride entry and empty checkout: actual compiled local screens. External provider requests were blocked for deterministic map/search failure states.
- Customer, merchant, General and checkout review/error: actual compiled local screens with synthetic persisted identities and controlled HTTP. No hosted account authentication, real inventory, provider payment, location or dispatch was established.
- Operations route: the actual protected route returned `{"error":"Authentication unavailable"}`. This was captured, not bypassed or presented as an authenticated operator journey.
- Operations component: the current source component and theme rendered using a separate esbuild harness with controlled Next links, synthetic operator and HTTP, plus the current production-build CSS. This proves component states only. Recovery/push/webhook status values in these screenshots are synthetic, not production health findings.
- No WhatsApp conversation, supported handset, hosted role journey, payment wallet or live funds flow was audited by this capture run. FreshStop is intended pilot scope, not confirmed participation or live availability.

Files under `coverage/pilot-experience-browser/`: `report.json` (84 baseline captures), `operations-report.json` (12 component captures), four `unpaid-track-*` screenshots, and two `merchant-active-*` screenshots with `merchant-active-report.json`. The unpaid-track captures used a temporary capture command and the same controlled fixture helper. Capture logs live outside Git under `/workspace/.nowww-cloud/pilot-experience-*baseline.log`. Inspect screenshots before relying on a finding.

## Coverage

| Screen or state | Widths | Themes | Evidence |
| --- | --- | --- | --- |
| Home, ride entry, empty basket | 320, 390, 430, 1280 | Light, dark | Compiled local public UI |
| Collection quote review and checkout-provider error | 320, 390, 430, 1280 | Light, dark | Compiled UI, controlled quote/confirmation/503 |
| Customer empty, merchant empty, General offline | 320, 390, 430, 1280 | Light, dark | Compiled UI, controlled role/API |
| Protected operations route | 320, 390, 430, 1280 | Light, dark | Actual authentication block |
| Customer and merchant loading/error | 390 | Light, dark | Responses deliberately held or failed |
| General permission denied and jobs error | 390 | Light, dark | Controlled GPS denial / failed jobs read |
| Operations empty | 320, 390, 430, 1280 | Light, dark | Source-component harness |
| Operations loading/error | 390 | Light, dark | Source-component harness |
| Unpaid tracking payment ready/network error | 390 | Light, dark | Compiled UI, controlled unpaid booking |

The General baseline omitted `/api/drivers/payouts`, so its visible payout warning is a deliberate unconfigured fixture response. It does not establish a broken payout integration. The ride map/search were unavailable because their external requests were deliberately blocked; this does not establish a production Mapbox outage.

## Five consequential findings

1. **P1 — Checkout recovery is inconsistent across entry points.** After the controlled `/order` confirmation succeeded and checkout returned 503, the screen retained “Continue to test checkout · R40.00” and “Change something”, without an original-order status link. Source inspection confirms `placeAndPay` calls confirmation again on the next click. The server may deduplicate the same token, but this is weaker UX and reload protection than the existing Noah basket. Preserve the original order reference and require read recovery for an uncertain confirmation; never infer unpaid from a dropped response. Evidence: `checkout-provider-error-320-dark.png` and the review/error set.
2. **P1 — Shared payment-button network error claims a financial outcome it cannot establish.** The unpaid tracking page says “Nothing has been charged” after an interrupted checkout request. A browser network failure does not establish provider state. Show uncertain status and a safe retry/status action instead. Evidence: `unpaid-track-network-error-390-light.png`, inspected in both themes. Payment agent owns the shared button correction.
3. **P2 — Ride form exceeds a 320px viewport.** Both light/dark documents measured 331px wide at `innerWidth=320`; all other baseline screen/width combinations fit. Route controls and long tier cards are cramped, and five choices plus two optional direction fields delay the fare action. Preserve all tiers and explicit review while constraining the form and grouping optional details. Evidence: `ride-entry-320-light.png` and recorded documentWidth in `report.json`.
4. **P2 — Several frequently used mobile controls have small touch heights.** Pickup “Use my location” measured 32px high; portal Refresh and alert controls measured 36px, beneath the conservative 44px reach target. This is a measured usability improvement, not a claim every control violates a specific WCAG criterion (spacing also matters). Preserve their labels and visual system while checking reach at 320px. Evidence: recorded button dimensions in `report.json` and the inspected ride/merchant screens.
5. **P2 — Operations initial loading lacks an accessible textual status.** The held read leaves an unlabeled spinning icon beneath “Live operations”; no role=status or loading text was present. Refresh remains visible. Add a short named status and retain the existing no-fabricated-data behavior. The customer/merchant loading and error states were present. Evidence: `operations-controlled-loading-390-dark.png` and source inspection.

A follow-up active-merchant capture refuted the initial hypothesis that all fulfilment work is buried: the existing paid-order banner already shows “Accept & prepare” near the top, at document Y=542px on 390px light/dark. The empty page is 2,837px tall, but it is not evidence an incoming paid order lacks priority. No merchant reorder is justified from the empty screenshot alone. Preparing/ready priority still needs its own state review.

The fixed mobile bottom navigation overlaps content passing beneath it in initial full-page captures, including the tracking payment action. This alone is not proof an action is unreachable: it must be checked at focus, scroll and keyboard boundaries before treating it as a release defect. Keep a safe focus/scroll offset and verify the consequential action can be brought above the navigation.

## Measured task surface

At 390px light, home exposes one Noah textarea. Ride entry exposes two location text inputs and two optional instruction textareas; there are five ride-option buttons. The route/fare action is followed by an explicit route/fare approval checkbox and confirmation action; provider authentication remains a separate required step. These are visible control counts, not timings or a completed journey.

The preselected collection fixture requires “Review the price”, then the explicit priced checkout button (two observed clicks), before provider authentication. Delivery requires a selected valid address. The collection review itself contains no editable input fields. No customer completion-time claim is made.

Merchant empty-state control surface has one pickup input, five product/category/description controls and one availability checkbox. Product name and price are marked required. General offline has no editable fields; going online initiates the location requirement. Small controls measured include pickup “Use my location” at 32px high and several secondary portal controls at 36px. Check spacing and 44px touch reach in the narrow polish pass.

## Narrow implementation and verification plan

Preserve the current brand, approved transactional copy, all ride tiers and server-calculated fares. Constrain the ride fieldset and mobile inner padding; put optional destination instructions behind an accessible disclosure. Retain booking context on checkout errors and use the same owner-scoped opaque recovery marker as the existing Noah basket. Do not store quote tokens, locations or payment details in that marker. Do not activate a provider or describe card/wallet/crypto availability from these fixtures.

Capture the resulting 320/390/430px light/dark screens and desktop, verify keyboard disclosure/focus and reduced motion, and assert a repeated checkout attempt uses the same original booking. Keep unknown confirmation blocked until authoritative read recovery. Repeat existing ride recovery and commerce assertions rather than weakening them. Hosted authenticated accounts, actual merchant acceptance, payment eligibility and physical-device acceptance remain separate gates.

## Implemented candidate increment (not production)

The ride fieldset now constrains its minimum width and uses slightly smaller mobile inner padding. Optional destination directions use a native keyboard-operable disclosure; all five ride tiers remain. The operations initial spinner has an explicit `role="status"` and “Loading live operations…” text.

Checkout now shares the existing `noah-order-recovery:{owner}` opaque quote-ID marker with Noah. It saves the marker before confirmation; successful confirmation retains its original booking for checkout retry. Unknown confirmation, reload or another channel requires read recovery against the exact `noah_{quoteId}` booking, owner and recognized lifecycle before the marker can clear. A 404 or mismatched owner leaves it locked. Account or role change remounts local UI and retires late responses without deleting the former account's marker. No signed token, location or card information is stored in the marker.

Six controlled order-component browser groups passed (light/dark × known checkout failure, unknown confirmation, account/role switch). The known case retried network, non-JSON 502 and JSON 503 failures against one booking: one confirmation, three checkout attempts. The unknown case edited the local cart then reloaded; no new quote/confirmation was sent, stale 404 and mismatched-owner reads retained the marker, and only the exact authorized read recovered it. A delayed former-owner confirmation did not open checkout. These use actual order source, store and theme with controlled AppShell/Next navigation and HTTP, plus the baseline build CSS; they do not replace final compiled-application verification.

Scoped ESLint, web typecheck and the existing three terminology assertions passed. The integrated compiled verification below passed. The hosted-role/device/provider gates remain explicit; these controlled browser checks do not establish a paid pilot.

## Fresh integrated compiled verification

Candidate build `jk_2Owv2KmcdCv4vO9peY` ran on local port 3031. All three reports below belong to this build and include candidate source hashes, the base source commit and the capture time. They are controlled identities/HTTP on the real local compiled application or the explicitly identified component harness. They do not authenticate hosted participants or contact a payment provider.

| Current evidence | Actual result | Boundary |
| --- | --- | --- |
| `coverage/pilot-experience-candidate-browser/polish-report.json` | **8/8** exact groups, complete=true | Real compiled `/ride`: 320/390/430/1280 × light/dark; controlled saved route and quote |
| `coverage/pilot-experience-candidate-browser/order-compiled-recovery-report.json` | **4/4** exact groups, complete=true | Real compiled `/order` and hydration: light/dark × known checkout failure or unknown confirmation |
| `coverage/pilot-experience-candidate-browser/order-recovery-report.json` | **6/6** exact groups, complete=true | Actual order/store/theme component with controlled shell/navigation/HTTP and this final build's CSS; includes account/role switching |

Ride results: document width now equals the viewport at all four widths, including **320px** (baseline was 331px). All five choices remain. Keyboard Enter opens/closes the native optional-directions disclosure, and its editable text survives closing. Reduced-motion mode and the existing text-contrast/layout assertions passed. Measured enabled fare-button contrast: **4.876:1 light**, **9.413:1 dark**; the enabled confirmation button also passed 4.5:1. The focused fare action's centre was unobscured in every group. At mobile widths its measured bottom was approximately 523px, above the navigation top at 812px in the 900px test viewport. The initial full-page screenshots' fixed navigation overlap does not establish an unreachable/focus-obscured action.

Compiled checkout results: each known-failure case sent **one confirmation and three checkout attempts for the same booking**, covering interrupted network, non-JSON 502 and JSON 503. After reload, a stale 404 left recovery locked; a returned booking belonging to another owner also failed recovery. Only the exact expected booking, owner and recognized status cleared the opaque reference. Each unknown-confirmation case sent **one confirmation, zero checkout attempts**; reload retained the reference, disabled new review/edits, and required the same authoritative read sequence. No browser/model total established payment success. The component groups separately confirmed an old owner's delayed response cannot start checkout after an account change and that returning with a changed role preserves the original marker.

Fresh screenshots visually inspected: narrow light and mobile dark ride layouts; compiled light checkout retry, dark unknown confirmation, light stale-404 recovery lock and dark recovered order. Before/after selections are listed below rather than committing every capture.

### Compact preview selection

- Before narrow ride: `coverage/pilot-experience-browser/ride-entry-320-light.png`.
- After narrow ride: `coverage/pilot-experience-candidate-browser/ride-polished-320-light.png`.
- After dark ride: `coverage/pilot-experience-candidate-browser/ride-polished-390-dark.png`.
- Before checkout failure: `coverage/pilot-experience-browser/checkout-provider-error-390-light.png`.
- After checkout retry: `coverage/pilot-experience-candidate-browser/order-compiled-checkout-retry-390-light.png`.
- Unknown confirmation stays locked: `coverage/pilot-experience-candidate-browser/order-compiled-unknown-404-lock-390-dark.png`.
- Desktop after: `coverage/pilot-experience-candidate-browser/ride-polished-1280-light.png`.

### Remaining usability and acceptance risk

The 32px location action and some 36px secondary portal actions remain candidates for a measured mobile touch-target pass. This increment did not enlarge them globally or claim formal accessibility certification. Preparing/ready merchant priority, representative handset keyboards, intermittent real mobile connectivity, device push and authenticated hosted role journeys still need their own acceptance. The active-merchant capture already proves an incoming paid order has a top-of-page acceptance banner; retain that behavior. FreshStop branch participation, approved operating policy and live card/wallet/crypto/payment eligibility are external pilot gates, not outcomes of this audit.

Selected before/after screens are packaged in the [candidate review](previews/paid-pilot/README.md). The original capture reports and exact candidate source manifests are in [current evidence](evidence/paid-pilot/).
