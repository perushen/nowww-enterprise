# Independent final compiled local smoke

25 October 2026 SAST. Actual compiled Next server at local port 3034, build **`Y0J9vb6Xk6ZDB6pjUBfnv`**. The served App Router HTML contains that exact build identifier, rather than relying only on the local build-ID file.

**8/8 checks passed:** local health returns HTTP 200/database up; the test-crypto page returns its compiled client/Suspense shell; spoofed actor/admin headers cannot read or initialize x402, open ordinary checkout, retrieve booking-specific payment options, read a booking or access private service-intake controls. Every protected request returns 401 without booking/attempt/receipt data. The x402 and service-intake rejection responses include required no-store headers.

The source comparison against [strict-tls-source.json](strict-tls-source.json) found **all 982 manifested files unchanged**, no missing files and no additional tracked/unignored paths in the application/component/library/mobile/Prisma/scripts/tests/workflow scope. This is the manifest's recorded scope, not a claim that ignored credentials or generated build files were inventoried.

The [actual result](strict-tls-compiled-smoke-independent.json) records request statuses, cache behavior, body hashes, current build and source-manifest hash. The [initial check](strict-tls-compiled-smoke-independent-initial.json) preserves an incorrect fixture expectation: raw HTTP was initially expected to contain client-only test-USDC copy. Next correctly returned its `useSearchParams` Suspense/client-rendering fallback. No application source changed; the corrected HTTP assertion verifies that actual compiled boundary and makes **no client-hydration claim**. Authentication checks had not yet executed when the first assertion stopped that attempt.

Readiness remains BLOCKED in local health; this smoke does not override provider/operational gates. Requests used no hosted credentials or sessions. There is no authenticated owner/other-owner journey, browser wallet, real-device, provider, hosted database/TLS or production acceptance claim. No financial action or source edit was performed by this reviewer.
