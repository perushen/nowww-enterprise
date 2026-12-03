# x402 test-checkout component preview

25 October 2026, Africa/Johannesburg. These screenshots render the actual `app/checkout/x402/X402Checkout.tsx`, Zustand session and theme against HTTP, identity and wallet fixtures. They are **component previews**, not authenticated hosted pages, actual wallet acceptance, an onchain payment, a live paid order or a complete application release. The surrounding Next AppShell is not mounted in this component harness.

The exact API model, private-account retirement, wallet request composition and uncertainty recovery were exercised in 28 controlled browser groups with zero failures. Source hashes are in `coverage/x402-browser/source-manifest.json`; `stylesVerified` is true. Every requested width (320/390/430/1280 CSS pixels) passed the browser helper’s horizontal-overflow and measured text-contrast checks in both themes. This is scoped evidence, not full WCAG certification.

The integration lead reran all 28 groups using styles from the final compiled build `ro-bT_GiuSPJsKDc9Jt0z` on local port3034. See `css-provenance.json` for actual retrieved stylesheet hashes and build identifier. These component fixtures still do not test compiled financial route logic. Separate [compiled smoke checks](../../../evidence/continuation-2026-10-25/compiled-smoke.json) prove the local page/health response and anonymous/spoofed API denial; they do not establish authenticated hosted or wallet acceptance.

## Review

| Width | Light | Dark |
| --- | --- | --- |
| 320 | [Review](review-320-light.png) | [Review](review-320-dark.png) |
| 390 | [Review](review-390-light.png) | [Review](review-390-dark.png) |
| 430 | [Review](review-430-light.png) | [Review](review-430-dark.png) |
| 1280 | [Review](review-1280-light.png) | [Review](review-1280-dark.png) |

Interrupted submission: [light](unknown-390-light.png), [dark](unknown-390-dark.png). No automatic proof resubmission or new signature follows the unknown result. Recovery marker contains only an owner/order-scoped `submitted` flag, never a signed proof. If storage throws or silently drops the marker, the proof POST is refused and this view stays read-only. A wallet left open past expiry cannot submit its returned signature; the screen states that no proof was submitted.

All displayed people, booking references, recipients, token amounts and conversion policy are synthetic fixtures. Test USDC is explicitly labelled and does not establish any approved mainnet receiving wallet, exchange rate, account or funds-flow policy. The wallet signature bytes are controlled fixtures; real EIP-712/protocol/database verification is a separate evidence layer.
