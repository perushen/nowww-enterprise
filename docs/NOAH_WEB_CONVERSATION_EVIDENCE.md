# Noah web conversation evidence

This focused change preserves the NOWWW logo, fonts, palette, storefronts and Noah identity. The existing home conversation and full `/agent` workspace share the same conversation engine, thread and controls. No deployment, payment activation, paid speech service or production records were used.

## Captured flow

1. **Home entry — healthy.** The original homepage and conventional marketplace route remain available. Baseline captures: `coverage/noah-web-baseline/01-home-{390,1280}-{light,dark}.png`.
2. **Full conversation entry — healthy.** The existing Noah identity, welcome, navigation and preferences remain. Baseline captures: `coverage/noah-web-baseline/02-agent-{390,1280}-{light,dark}.png`.
3. **Research response — passes controlled browser checks.** Research cards distinguish published opening hours from NOWWW ordering eligibility. Unknown hours remain unknown. Source details show retrieval time separately from unverified publication time. Captures: `coverage/noah-conversation-browser/01-research-*` and `01a-sources-*`.
4. **Reading and keyboard interaction — passes controlled browser checks.** A reader who has scrolled away keeps their position as another turn arrives. A latest-reply control returns to the answer's beginning. Keyboard-operated disclosure cards preserve reading position; reduced motion disables reply animation. Captures include a visible keyboard focus outline in `01a-sources-*`.
5. **Mobile composer — passes controlled viewport checks.** Screenshot inspection caught an intermediate home-panel regression that put the composer under the fixed mobile dock (`regression-mobile-home-before.png`). The working home conversation now has a bounded scrolling thread and keeps its composer above the dock at 390×900 and 390×540. It reveals the rendered conversation once; further replies and expanding cards do not move the page. Captures: `03-home-*`, `03a-home-short-*`, and `02-short-viewport-*`.
6. **Stop and connection recovery — passes controlled browser checks.** Stop cancels waiting for the read-only answer, preserves unsent drafts and offers an explicit retry. Retry preserves the original question without adding a second user turn. Late stopped replies are ignored. A connection failure retains the question and offers recovery. Capture: `04-recovered-390-dark.png`.
7. **Account isolation and checkout recovery — passes mounted-component browser checks.** Account changes retire pending answers, composer/budget/location drafts, basket items, quote review and late results. A prior account's late quote, confirmation or payment-checkout response cannot navigate or initiate a follow-on write. An ambiguous confirmation retains the reviewed draft and points to Orders; it does not automatically repeat confirmation. An owner-scoped browser recovery marker containing only the quote ID is written before confirming and survives reload/account round trips. If storage cannot preserve it, no confirmation request is sent. An explicit read of the exact original booking can expose tracking and retire the marker; a 404 or mismatched ID never unlocks another confirmation. A typed authoritative quote rejection requires a fresh review; an untyped legacy 409 remains ambiguous and cannot unlock a fresh quote. The pay action names the amount and requires explicit review consent.
8. **Memory controls — controlled browser assertion.** A relevant memory reply exposes the existing consent/edit/delete panel. Asking to remember or forget something, and opening the controls, performs no memory write.
9. **Private text — controlled browser assertion.** The original request is checked locally for safety before redaction. Only the latest 24 bounded user turns are transmitted as history, with an additional UTF-8 byte budget under the server’s 64 KiB request cap. User chat, history, retry snapshots and outgoing prompts use the shared redactor. Payment numbers and credentials are removed before displaying the user message. Numeric product identifiers remain unchanged in structured product-to-quote data.

## Final production-build verification

Production `next start` on source commit `c512b1d92d4e8c88c6d878f9f68b1a08836ef44e` (build `4eWsQj7kL5IzRNGtvCWU9`): **14/14 application-route browser groups** and **13/13 mounted-component isolation/recovery groups** passed. Reports include run timestamps, source hashes and production runtime provenance. The application-route report lists exact current-run screenshot hashes; older development/intermediate captures are not release evidence.

## Reproducible checks

```sh
SMOKE_BASE_URL=http://127.0.0.1:3023 SMOKE_CHROMIUM=/usr/bin/chromium node scripts/verify-noah-conversation-browser.mjs
SMOKE_BASE_URL=http://127.0.0.1:3023 SMOKE_CHROMIUM=/usr/bin/chromium node scripts/verify-noah-account-browser.mjs
```

The first script exercises the actual Next application routes with explicitly intercepted synthetic API responses. It covers 390/1280 widths, light/dark themes, source disclosures, contrast sampling, scroll, short viewports, home parity, pending requests, stop/retry, network failure and privacy.

The second script bundles the actual React `AgentOrder`, `IntentHome`, `useNoah`, `CommerceBasket` and Zustand session store into a test-only browser fixture. It replaces the Next shell/navigation, device geolocation and optional profile/active-order/Control Room widgets so an account switch can be triggered while the components remain mounted. Its controls are never included in application source. All requests are intercepted; there are no real actors, merchants, confirmations, checkout sessions or providers.

Each report includes start/finish timestamps and SHA-256 hashes of the relevant source files:

- `coverage/noah-conversation-browser/report.json`
- `coverage/noah-account-browser/report.json`

The bootstrap baseline ledger, root release ledger and final production-build run establish whole-checkout/build provenance. Development-server captures alone are not production-release proof.

## Limits

These checks do not prove live branch hours, inventory, serviceability, model/search credentials, paid provider operation, real financial outcomes or universal accessibility. A shorter desktop-controlled visual viewport approximates keyboard space; an actual mobile operating-system keyboard and screen reader were not exercised. Screenshot inspection and browser contrast sampling are narrower than an accessibility compliance audit.

No existing browser speech provider or attachment pipeline was found. Voice and attachment controls therefore remain absent, with text input available. No new STT provider or unsupported language-coverage claim was added. The requested language in task state is not treated as proof that every generated or deterministic response uses that language.

The owner-scoped recovery marker is intentionally retained until the original order is authoritatively checked or the server explicitly rejects that confirmation. It stores no token, address, payment details or prose.

Legacy unowned basket drafts are discarded. Owner-scoped drafts restore quantities only against the current catalogue; they cannot restore another account's draft or stale client-supplied prices. A guest may need to choose items again after signing in.

The Product Design audit skill was read and local saved-context preflight found no saved context. Its Browser skill/critical-overrides resources were unavailable in this session. Captures used the repository's existing local Playwright harness; this is a source-first local implementation review, not a claim that every remote plugin workflow completed.
