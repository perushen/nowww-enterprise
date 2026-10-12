# Native dashboard regression checks

These checks render the actual Expo Router merchant and General screens through
React Native Web. HTTP, auth sessions, orders, money amounts and locations in the
harness are explicitly synthetic and restricted to loopback. They do not prove
Supabase sign-in, payments, push delivery, device location or physical fulfilment.

Install both lockfiles and use Node 22. Start a **fresh** isolated Metro:

```sh
cd mobile
CI=1 EXPO_OFFLINE=1 \
  EXPO_PUBLIC_API_URL=http://127.0.0.1:59999 \
  EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:59998 \
  EXPO_PUBLIC_SUPABASE_ANON_KEY=synthetic-local-public-key \
  npx expo start --web --port 8082 --clear
```

In another shell, from the repository root:

```sh
node mobile/scripts/verify-dashboards.mjs
```

The harness uses Playwright Chromium; set `SMOKE_CHROMIUM` when supplying an
installed executable. `NATIVE_DASHBOARD_BASE` can select another loopback Metro.
Do not point this harness at production or use actual auth credentials. Restart
Metro after screen changes: CI mode does not watch, and cached code can give a
false result.

Twenty independent light/dark cases exercise partial read failures and retry,
retained action errors across polls, an old read cancelled before preparation,
private-panel clearing on account replacement, input locks during actions,
ride completion without a delivery code, approved Generals with expired offers
and pending Generals with fresh offers. Theme assertions inspect rendered text
colours. Screenshot and completion evidence is written to the ignored
`coverage/native-dashboards/` directory. The report explicitly records that
providers and handsets were not verified.

The runtime polling/cancellation regressions are in
`tests/mobile-dashboard-poll.mts`. Separate actual-module location race tests use
synthetic Expo adapters to verify that a held fix cannot cross accounts and
background start/stop operations retire in order. Physical devices must still
prove foreground/background GPS, permissions, push delivery and lock-screen
behaviour before the staffed pilot.
