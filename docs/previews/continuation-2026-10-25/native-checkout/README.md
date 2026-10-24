# Native checkout recovery preview

25 October 2026 SAST. These are controlled component screenshots of the actual native checkout source rendered through React Native Web at 390 × 844 CSS pixels. Authentication, order/payment state and external-browser handoff are synthetic. They do not show a real payment or hosted role. Approved existing native colors and styles are reused; app chrome and loaded font assets are outside this isolated harness.

- [Light: unknown payment remains blocked](light-unknown-payment.png)
- [Dark: unknown payment remains blocked](dark-unknown-payment.png)
- [Light: account switching retires the previous order](light-account-switch.png)
- [Dark: account switching retires the previous order](dark-account-switch.png)
- [Light: server integer order, credit and amount due](light-credit-review.png)
- [Dark: server integer order, credit and amount due](dark-credit-review.png)

[Exact tests and source hashes](../../../evidence/continuation-2026-10-25/native-checkout/final-report.json). The initial failing report is retained separately; baseline screenshots were not retained, so no before/after visual comparison is claimed.
