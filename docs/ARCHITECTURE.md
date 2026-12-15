# Architecture overview

NOWWW uses one shared application backend for the web and Expo clients. The browser or handset proposes an action; the server owns current catalogue facts, route prices, identity, transitions and settlement.

## Layers

- **Clients:** `app/` and `components/` implement the web experience and portals. `mobile/` contains the Expo Router app. The clients do not define authoritative prices or mark a payment settled.
- **Application boundary:** `app/api/` is the HTTP entry point. Check identity and permission with each operation, including role and ownership, not only on navigation.
- **Domain:** `lib/` contains shopping, checkout, inventory, bookings, dispatch and operations. Noah’s suggestions and a basket draft are not a booking or a payment authorization.
- **Persistence:** PostgreSQL and Prisma store the catalogue and state. Versioned migrations are in `prisma/migrations/`. Supabase Auth supplies signed identity where configured.
- **Providers:** Payment, routing, AI, notifications and messaging are separate integrations. Verify availability and credentials independently in the intended environment before enabling a service.

## Commerce flow

1. Build a reviewable shopping brief and obtain catalogue candidates.
2. Display the verified basket and obtain a server-priced quote.
3. Require approval of the current terms before creating an order.
4. Keep provider settlement and fulfilment as separate states. Accept settlement only from the configured authoritative confirmation path.
5. Route work to the correct merchant and eligible delivery partner; record confirmations and support exceptions without exposing private data.

Test pure decisions with fixtures and database behavior on disposable PostgreSQL. A simulator or local browser harness is not evidence of a real payment, delivery, signed app or handset notification. See the [contributor workflow](../CONTRIBUTING.md).
