# NOWWW client demo | offline fallback

**Status: recorded simulation, not a live pilot.** The page built below is a portable
walkthrough of recorded browser fixtures. It works from a local `.html` file with
Wi-Fi off. It does not load NOWWW, ask for sign-in, send requests, place orders,
take payment or book rides. Keep production and merchant approval screens out
of the client demo.

## Assemble the verified fallback

1. From one **successful CI run for the same reviewed Git commit**, download
   and extract these three GitHub Actions archives into their identically named
   subdirectories under a private local directory. Each subdirectory must contain
   its own `report.json` and PNGs, without an extra nested directory:
   - `onboarding-browser-evidence/`
   - `storefront-browser-evidence/`
   - `pilot-browser-evidence/`
2. Use the run's full head SHA and run number. On this candidate the source was
   `a4473108f878612ad71ee75bf9025d92d3beb833`, [CI run 47179921495](https://github.com/perushen/nowww-enterprise/actions/runs/47179921495).
   Replace both together when using a newer candidate. Never mix archives from different runs.
3. From the repository root:

   ~~~sh
   node --test tests/client-demo-packaging.mjs
   node scripts/build-client-demo.mjs "$EVIDENCE_DIR" \
     a4473108f878612ad71ee75bf9025d92d3beb833 47179921495
   ~~~

   Output: `coverage/client-demo/NOWWW-client-walkthrough.html`. Keep one private
   offline copy and open it in a browser with networking disabled before the meeting.
   No dependencies are needed to assemble it besides Node. The generator rejects
   incomplete, failed, non-synthetic and structurally mismatched inputs. File
   identity outside those checks depends on choosing the archives from the same
   run; the SHA is a presenter-visible label, not a signature.

## Suggested run of show (5–7 minutes)

| Stop | Put on screen | Say / do not imply |
| --- | --- | --- |
| 0 | Yellow scope notice | “This is a recorded simulation. Nothing will charge or dispatch today.” |
| 1 | FreshStop Umkomaas storefront | The proposal can be browsed and filtered; ordering is disabled. |
| 2 | Customer onboarding | Review and corrections are shown through synthetic onboarding. No account is created. |
| 3 | Merchant portal | Catalogue editing, accepting and preparation are from a separate synthetic merchant, not FreshStop. |
| 4 | General delivery | Explain a test acceptance, collection and handover. This is not the same transaction as the storefront. |
| 5–6 | Ride quote and General ride | Explain route/tier review and explicit confirmation. The rider fixture exercises checkout failure/retry; the General fixture is a separate simulated ride. |
| 7 | Ops talking points | Explain approvals, state agreement and reconciliation. No Admin UI capture or live feed is included. |

If asked to prove a single end-to-end transaction, cite the separate real-Postgres
synthetic lifecycle verification: it runs checkout-free fixture settlement,
merchant/General transitions and balanced ledger assertions. It is evidence that
the core steps compose in isolation, not proof of an actual FreshStop delivery or
passenger trip. Keep live checkout, wallets, WhatsApp, physical handset acceptance,
verified store stock and real dispatch off the demo claims.

For a **new** recorded demo, rerun the repository's loopback-only fixture
suites in a clean checkout with synthetic-only environment, no production
credentials, and the local built app bound to `127.0.0.1`. The existing
`verify:onboarding:browser`, `verify:storefront:browser` and
`verify:pilot:browser` instructions are in [README.md](../README.md).
If a fixture fails, do not improvise on a public URL; use the last approved
offline capture and identify its older commit.
