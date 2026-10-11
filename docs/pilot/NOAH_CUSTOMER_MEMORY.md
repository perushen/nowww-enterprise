# Noah customer memory

Implemented 11 October 2026; controlled customer-supplied personalisation, not autonomous behavioural learning.

## Customer journey

After customer onboarding redirects to the customer portal, Noah offers a consent invitation. The same invitation is available on the Noah welcome screen. Fourteen optional topics appear one at a time: household, usual basket budget, neighbourhood, cuisine, spice, dietary preference, pantry basics, ordering style, substitution preference, merchant preference, fulfilment preference, language, tone and shopping routine. Customers can skip, pause, resume and edit any topic. Declining suppresses the automatic invitation. Account → Noah’s memory provides the same controls.

Persistent memory is off by default. In-app offers consent is separate, optional and off by default; it is not permission for email or WhatsApp marketing. This change records that consent but does not invent promotions, merchant pricing or dispatch estimates.

## What currently influences shopping

Saved budget and diet are bounded server-side defaults, overridden by explicit current requirements. Deterministic meals/lists and model suggestions validate products against those defaults; model quantities are checked against aggregate budget. Tone modifies meal introductions. Household size is offered for confirmation when servings are missing, never assumed to authorise a basket. Usual pantry staples are disclosed in plan notes and remain in the basket until actual quantities are confirmed. Other captured topics provide a customer-editable preference foundation; automatic offer ranking, full multilingual replies and fulfilment selection are not claimed verified by this release.

Explicit durable chat statements about usual household, budget or spice can produce a single “remember this?” prompt. A second customer click is required to save. No background profiling of purchases, address, health, payment data or third-party conversation occurs. The model receives a constrained catalogue, not the stored profile or private area.

## Storage and permission boundaries

Versioned bounded JSON under User.address.noahProfile; no schema migration. Only Supabase-authenticated USER identity can read/write its own validated preferences. Demo headers and ADMIN bypasses are refused. Mutations require same-origin JSON, a matching verified customer ID, an optimistic updatedAt version and a parameterised database row lock. Account-profile and registration writers lock/re-read the same row before preserving sibling address fields. All preference responses are no-store. Public Noah remains usable when optional memory storage is unavailable.

Disable clears answers/skips and revokes offers consent. Delete removes the Noah profile field entirely. Server validation rejects unknown fields/versions, client timestamps, full addresses, coordinates, unrestricted free prose and sensitive fields. A change of account aborts pending chat requests and discards late replies.

## Evidence and limits

31 focused profile, API and account-profile tests passed locally: consent, strict input, self-only access, same-origin, optimistic version, role changes, delete, sibling preservation and stale-writer ordering. These storage tests use mocks and do not establish real PostgreSQL concurrency or production account behaviour. Existing 22 profile/signature/channel suites passed separately with synthetic catalogue fixtures. Full repository CI and browser component evaluation are required for publication; append actual results below.

Production merchant participation, current stock/prices, Paystack approval and the TRL 7 live demonstration remain external pilot gates. This feature makes no claim that those gates passed.

## Actual component browser evaluation

107 assertions passed at 1280×960 and 390×844, zero runtime errors. Real profile/suggestion/chat components with compiled app CSS and synthetic API/store fixtures: one-question flow, save/skip/edit/revisit/disable/delete, rejected writes, wrong owner, switch while request pending, immediate next-account send and ignored late reply. Proof includes an explicit synthetic banner. 39 focused backend/profile tests passed. Full repository CI must additionally pass before merge.

Reproduce the synthetic browser checks from repository root: `node scripts/verify-noah-profile/build.mjs`, then `node scripts/verify-noah-profile/test.mjs` with Playwright/Chromium installed. See the adjacent README for scope and output. The harness imports the actual product components; API and accounts are synthetic.
