# Compatible dependency refresh — 10 October 2026 SAST

Baseline source: `7920703feaf5b2c7fc67dbe8b35f0e7341b4a21b`. Verdict **NO-GO — BLOCKERS REMAIN**.

## Implementation and review

Only package-lock.json changed. Package.json is byte-identical; all declared/direct versions remain unchanged, including Next16.4.0 and Prisma7.8.0. No overrides, major upgrades, force audit fix or application/UI changes were introduced. A separate owner performed the refresh in a temporary copy; the root independently checked all18 updated/added records against27 resolving parent dependency edges and verified every constraint is satisfied. Six additional records resolve optional nested Tailwind WASM dependencies; no package record was removed.

## Executed results

| Scope | Before | Fresh updated-lock audit |
| --- | --- | --- |
| Full dependency graph | 15 high, 5 moderate /20 affected package entries | **9 high, 4 moderate /13 entries** |
| npm audit --omit=dev | 7 high, 5 moderate /12 entries | **4 high, 4 moderate /8 entries** |

The root independently reran both registry audits; both exited1 because findings remain. Clean `npm ci --ignore-scripts --no-audit --no-fund` passed (542 installed packages); 46 focused migration tests passed, zero failures/skips. Full application/database/mobile [CI 38039180066](https://github.com/perushen/nowww-enterprise/actions/runs/38039180066) for exact source `340be5e290c662b29434de737e50d03fa22918d7` completed **SUCCESS** at **2026-10-10 08:52:56 UTC / 10:52:56 SAST**: 1,514 unit tests, 71 PostgreSQL tests including all seven migration safety cases, 217 additional checks, fresh35/base33→35/schema agreement, web typecheck/build/lint (0 errors, 3 existing warnings), and 18/18 Expo Web Chromium screens. Root and independent reviewer retrieved all three actual logs and confirmed checkout `1abbf9d8b18414a4921553dccd8b62627d858924` has the same tree `2b533b11dc137092a87a0b826f5ce2fd4a2fdadb` and correct source/base parents. [Structured current-source results](20261010-dependency-ci.json). These are isolated engineering checks, not hosted provider/merchant or physical-device commerce evidence. Successful migration CI38007829863 on source792 remains exact historical evidence for the old lock. [Structured reproducible audit and versions](20261010-dependency-audit.json).

## Exact lock changes

| Package path | Before | After |
| --- | --- | --- |
| @tailwindcss/oxide-wasm32-wasi/@emnapi/core | new optional nested resolution | 1.11.1 |
| @tailwindcss/oxide-wasm32-wasi/@emnapi/runtime | new optional nested resolution | 1.11.1 |
| @tailwindcss/oxide-wasm32-wasi/@emnapi/wasi-threads | new optional nested resolution | 1.2.2 |
| @tailwindcss/oxide-wasm32-wasi/@napi-rs/wasm-runtime | new optional nested resolution | 1.1.4 |
| @tailwindcss/oxide-wasm32-wasi/@tybys/wasm-util | new optional nested resolution | 0.10.2 |
| @tailwindcss/oxide-wasm32-wasi/tslib | new optional nested resolution | 2.8.1 |
| @typescript-eslint/typescript-estree/brace-expansion | 5.0.7 | 5.0.12 |
| baseline-browser-mapping | 2.10.43 | 2.11.28 |
| brace-expansion | 1.1.16 | 1.1.21 |
| browserslist | 4.28.6 | 4.29.3 |
| caniuse-lite | 1.0.30001805 | 1.0.30001815 |
| electron-to-chromium | 1.5.389 | 1.5.452 |
| fast-uri | 3.1.3 | 3.1.8 |
| js-yaml | 4.3.0 | 4.3.2 |
| nanoid | 3.3.16 | 3.3.20 |
| node-releases | 2.0.51 | 2.0.58 |
| source-map-js | 1.2.1 | 1.2.2 |
| update-browserslist-db | 1.2.3 | 1.3.4 |

## Remaining security gate

Remaining advisory roots include braces through ESLint's glob chain and exact-pinned Prisma descendants (deepmerge-ts, mysql2, Hono/node adapter and valibot). Package presence, severity labels and `omit=dev` do not establish public request-path exploitability. Prisma can remain in the production-retained graph as an optional peer of @prisma/client, so these findings cannot all be dismissed as development-only. Upstream-compatible remediation and complete runtime/build/tool reachability review remain required; any compensating control needs a concrete documented review and authorised risk decision before pilot launch.

The registry audit recommends semver-major Prisma6 / Next ESLint14 downgrades for several chains; these were rejected as incompatible with the baseline architecture. No automatic forced downgrade was attempted. Deepmerge-ts8 needs compatibility evaluation; unresolved braces must be remediated or independently assessed with explicit controls. Primary advisory URLs and exact affected ranges are preserved from the registry in the structured JSON, rather than asserting exploitability from counts.

No hosted credential, database, provider payment, customer message or production deployment was used. Restore/reinstall the prior lock in the isolated branch if verification fails; do not promote this patch before fresh exact-SHA CI. Existing commerce, hosted configuration, operator, recovery and TRL blockers remain in [gap register](../../NOWWW_GAP_REGISTER.md).
