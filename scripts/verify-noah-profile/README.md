# Synthetic Noah preferences UI verification

Actual components: `NoahCustomerProfile`, `NoahMemorySuggestion`, `useNoah`. Real compiled app CSS; only session/API responses are mocked. No real customer data, network calls, sign-in or order writes. The HTML forbids network connections via CSP.

Run from the repository root (esbuild, React, Tailwind/PostCSS already installed):

```sh
node scripts/verify-noah-profile/build.mjs
CHROMIUM_EXECUTABLE_PATH=/path/to/chromium node scripts/verify-noah-profile/test.mjs
node --import tsx --test tests/noah-customer-profile.mts tests/noah-customer-profile-api.mts
```

When copying this folder elsewhere, update only the relative command path. Builder resolves sibling harness files automatically. Test runner uses installed `playwright` first, otherwise the Codex runtime fallback. Install Playwright in a disposable environment if needed. Set `CHROMIUM_EXECUTABLE_PATH` outside this workspace.

Outputs: `demo-artifacts/noah-profile-audit/index.html`, `report.json`, ten viewport screenshots. Screenshot assertions run at 1280×960 and 390×844. No full-page screenshots because that changes dynamic viewport height in this Chromium environment.

Latest bounded verification: 107/107 browser assertions; zero runtime errors; 24/24 focused reducer/API tests. Checks cover separate default-off consent/offers; 14 one-at-a-time optional questions; failure, skip, edit, revisit, disable/delete; suggested preference confirmation; delayed-read/write account-switch races; hook abort/generation guards; customer-only mounting; measured light primary text contrast; no horizontal overflow.

These results do not prove live authentication, database availability, external providers or production deployment.
