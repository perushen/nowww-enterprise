# Independent x402 payment review

25 October 2026 SAST. Baseline source `2723c3888c290746b60a2bbc4cf7dff06553800d` plus the uncommitted continuation. This reviewer owns `tests/integration/x402-independent.mts` and these evidence records; the payment implementation is owned by a separate agent. No human credential, provider approval or operational acceptance is implied.

## Executed boundary

The independent suite exercises actual Next route handlers, owner resolution against real PostgreSQL records, Prisma transactions, installed `@x402/core` HTTP serialization/parsing, actual EIP-712 signing and signature recovery, payment settlement/accounting and private-table RLS. Ephemeral signing keys are generated only in the isolated test process. Only facilitator HTTP responses are controlled; no business logic or database transaction is stubbed. No chain transaction is broadcast and no real/testnet money moves.

Target: owned disposable loopback PostgreSQL `nowww_web_20261030`, 41 freshly replayed migrations. Required guards remain `NODE_ENV=test`, `NOWWW_INTEGRATION_TEST=1`, matching `NOWWW_INTEGRATION_DATABASE_NAME` and explicit loopback `DATABASE_URL`. These do not authorize hosted seeding or fixture replay.

Command:

```sh
NODE_ENV=test NOWWW_INTEGRATION_TEST=1 \
NOWWW_INTEGRATION_DATABASE_NAME=nowww_web_20261030 \
DATABASE_URL=postgresql://nowww:nowww@127.0.0.1:5433/nowww_web_20261030 \
node --import tsx --test tests/integration/x402-independent.mts
```

The URL is synthetic loopback configuration, not a hosted credential.

## Results

- First ten-case independent run: **10 passed**, zero failed/skipped.
- Expanded thirteen-case run: **12 passed, one failed** because the test expected a production request using local demo identity headers to authenticate. The application correctly returned 401. The corrected fixture retains the 401 assertion and separately invokes the owner-checking business service with the exact known owner to exercise its additional production-settlement guard. No application authentication, policy or assertion was loosened.
- Final corrected run: **13 passed**, zero failed/skipped, exit 0, approximately 1.91 seconds. Logs and hashes are recorded in [independent-x402-verification.json](independent-x402-verification.json).
- Release checks after the provider-specific cancellation copy and recovered-availability correction: **14 passed**, zero failed/skipped, exit 0. The final receipt-recovery assertion also requires `available=false` in the first response that finalizes payment, preventing stale payment availability. [Reviewed-file hashes](independent-x402-reviewed-files.json) are a post-run snapshot, not whole-tree provenance proof.
- Final protocol-pending release check: **15 passed**, zero failed/skipped, exit 0, approximately 2.38 seconds. It additionally covers both HTTP 200 and 503 `settlement_pending` responses retaining their exact transaction reference as UNKNOWN without paid accounting or another settlement request. The RLS fixture now uses its own transaction-scoped browser-like role and checks installed browser grants, so it does not assume Supabase roles exist in fresh CI or modify shared identities.
- Cleanup independently verified zero fixture users, bookings and `X402Attempt` records in target 30, and absence of the temporary ledger-failure constraint. All temporary RLS grants were transactionally rolled back.

## Acceptance exercised

1. Anonymous read denied; another real fixture owner cannot read the order. Browser-supplied `paid`/receipt fields are rejected without creating an attempt or accounting.
2. Legacy Stripe ownership cannot be taken over. An explicitly non-test booking cannot be paid with test tokens.
3. Three simultaneous preparations return the same persisted attempt/nonce and one initiation event, with no facilitator call or ledger entry.
4. Valid cryptographic signatures for the wrong amount, recipient or another order's review are rejected before any facilitator call.
5. Facilitator verification rejection never requests settlement or creates paid accounting.
6. A lost settlement response leaves a durable UNKNOWN exception. GET and repeated signed submission cannot call settlement again or mark paid.
7. A successful-shaped response with the wrong amount cannot become a receipt or paid booking.
8. Two simultaneous valid proof submissions cause one verify and one settle call. The exact original cents produce two balanced ledger entries and one payment confirmation; repetition cannot settle again. x402 funds are excluded from real payout calculations even without a legacy log flag.
9. Any installed `anon`/`authenticated` roles have no private-table grants. A temporary NOLOGIN/NOBYPASSRLS browser-like role cannot SELECT or UPDATE without grants. RLS hides all records and prevents UPDATE/DELETE even under accidental CRUD grants, applied only inside a rolled-back test transaction. Earlier local runs also directly exercised the existing `anon` and `authenticated` roles; the final portable fixture avoids requiring them on a fresh cluster.
10. A corrupted terms digest cannot be used for recovery, and the generic demo-paid helper cannot discharge the x402-owned obligation.
11. An actual PostgreSQL ledger CHECK failure after a successful controlled facilitator response preserves the receipt as SETTLED while rolling back paid status, settled event and all ledger entries. Production demo headers are denied and the owner-checking business service cannot finalize in a production environment. Restoring the isolated environment allows GET recovery from the durable receipt: one accounting commit, no second verify/settle call.
12. Changing the booking amount after review prevents external verification and preserves the immutable original amount.
13. Cancellation and credit release cannot rewrite the original reviewed payment amount shown by status recovery.
14. Actual cancellation policy GET on a paid test order states that token refunds need a separately reviewed transfer and that no transfer is promised or confirmed. It does not promise a bank credit, cancel the booking or make another facilitator call.
15. Both successful-HTTP and HTTP-503 pending-settlement responses retain the facilitator's exact hash and an unsuccessful/pending receipt as UNKNOWN, with an operator review event. GET and repeated proof POST preserve the hash without another verify/settle call or paid accounting.

## Independent challenges and corrections

Source review identified that initial work-in-progress guards allowed a non-test booking into test-token checkout and that GET could finalize a durable receipt before checking the environment. The implementation agent corrected these before the independent run reached them. Record these as **source-detected findings**, not executed exploit reproductions. The final suite independently verifies non-test rejection, production finalization denial and payout exclusion.

The cancellation-policy endpoint's generic bank-refund wording was also flagged and corrected by the payment implementation agent: test-token refund handling only records a separately reviewed transfer requirement. A recorded exception is not a transfer or confirmed refund. The fourteenth independent case verifies the final provider-specific policy copy and its read-only behavior.

## Limits and release recommendation

These checks establish a local controlled test-payment increment. They do not prove an actual facilitator settlement, testnet wallet journey, mainnet acceptance, current market conversion rate, live recipient approval, merchant funds flow, card/Apple Pay/Google Pay activation, hosted authenticated journey, physical fulfilment, device push or bank settlement.

UNKNOWN settlement deliberately has no automatic retry. Operators must verify the original transaction outcome; they must not manufacture a successful receipt or initiate a replacement payment. Refunds are a visible review requirement, not an implemented automatic token return. A processing event surviving a crash is visible to existing stuck-event operations after its documented window.

The full paid pilot remains blocked by the independent baseline gates and outstanding external acceptance. A production release, real funds movement or arbitrary TRL/enterprise-ready label is **not recommended** from this evidence. Final integration regression/build/browser verification and concrete release review remain the lead's responsibility; do not substitute this thirteen-case subset for the entire candidate's acceptance.
