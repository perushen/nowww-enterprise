# NOWWW founder actions — gated pilot candidate

Updated: 2026-10-26. This is the **smallest set of account/provider actions** that cannot be completed from code alone. No passwords, tokens, customer data or private keys belong in this document.

## Immediate operational blockers

**1. GitHub Actions is not assigning runners.** Open [candidate CI run 40267344157](https://github.com/perushen/nowww-enterprise/actions/runs/40267344157). Its mobile, web and database jobs failed in about two seconds, before any step ran and with no runner assigned. Check repository/org Actions access and any account billing or usage restriction shown to the owner. If GitHub displays an explicit reason, record its message and resolve that specific restriction. Do not label this a code-test failure.

**2. Merchant catalogue is failing live.** The public homepage and ride page returned HTTP 200, and mobile bootstrap returned HTTP 200 with `configured=true`, but `GET https://nowww.co.za/api/vendors/catalog?take=5` returned HTTP 500 on 2026-10-26. Inspect Vercel function logs and Neon compute/quota for that request. Verify real database accessibility before claiming commerce works. Do not substitute sample products or synthetic payment success.

**3. Production Neon quota.** A prior investigation found the production Neon project had exhausted its free-tier quota; this was not re-verified here. The owner must restore legitimate compute availability through the provider's allowance or plan decision. Do not reset the database or alter billing automatically.

**4. Vercel deployment allowance.** A protected preview deployment was rejected on 2026-10-25 with HTTP 402 `api-deployments-free-per-day`. Recheck after the provider's allowance refresh or resolve the limit through the account. Deploy the candidate to preview and run browser acceptance before any production promotion.

## Credentials and external service gates

**5. Payments.** Choose and finish verification for the approved South African PSP. Store live/sandbox bindings in the deployment's secret manager, never in chat or GitHub. Validate cards, available Apple Pay/Google Pay methods, webhook signatures, settlement/refunds and reconciliation before real-money pilot acceptance. x402 mainnet remains fail-closed until separately approved and independently tested.

**6. Android.** Produce a genuine pilot APK and physical-device checks through the existing Android workflow once runners work. Verify Android signing and Firebase/Expo push credentials where required; do not assume the JS export covers native GPS or push.

**7. iOS.** Apple Developer access, provisioning, signing and a physical device are required to validate an actual iOS build/TestFlight delivery. The new candidate CI Metro iOS export is a code-bundle gate only, not TestFlight evidence.

## Founder release decision

Approve a paid pilot only when the acceptance checklist in `NOWWW_IMPLEMENTATION_LEDGER.md` has objective supporting evidence. Until then, maintain a private/protected candidate and preserve all irreversible-action safeguards.
