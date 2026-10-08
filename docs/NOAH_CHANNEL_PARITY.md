# Noah text input and WhatsApp

Both channels call `answerFromCatalogue`. Catalogue search, meal planning,
recipes, shopping lists, dietary constraints, budgets, ride/parcel suggestions
and safety answers follow the same rules and feature flags. Neither channel
creates a purchase from a discovery answer or searches live web information.

## Conversation

Both supply the last six customer messages, each at most 2,000 characters.
Assistant messages, phone numbers, account identity and GPS coordinates are not
added to reasoning context. WhatsApp's active context expires after thirty
minutes of inactivity. Consecutive meal adjustments preserve the original meal
and updated servings/dietary requirements; a different request resets that meal.
An explicitly named supported town (for example, "I'm in Durban") persists in
WhatsApp context. `START OVER` clears context. `MORE` delivers subsequent pages
of a long answer without querying Noah again or dropping recipe steps.

## Selection and checkout

WhatsApp returns `/agent/review?proposal=<random token>`. Only its SHA-256 hash
is stored with the read-only selection. The latest three proposals are retained
in the existing thread JSON; each expires after thirty minutes. Starting a
Control Room flow replaces that context. A proposal never contains account
identity, phone, address, booking credentials or the customer's conversation.

Meal/list quantities are carried into editable baskets. Search matches remain
choices with no quantities selected until the customer adds them. Every merchant
has its own basket. Arrival re-reads current catalogue prices and availability;
preview merchants and unavailable items cannot enter checkout. Browser drafts
are scoped to this proposal and merchant across sign-in.

Reviewing a link is read-only. Orders still require authenticated `/api/agent/quote`,
the existing explicit confirmation in `/api/agent/confirm`, and secure card checkout.
Nothing is charged by a WhatsApp answer, `YES`, `MORE` or opening a selection link.

## Verification

- `tests/noah-channel-parity.mts`: real shared engine, three-turn meal parity,
  recipes, selection quantities, fresh prices, unavailable/preview exclusion,
  bounded history, city context, link expiry/redaction and complete MORE delivery.
- `tests/integration/noah-review-postgres.mts`: actual PostgreSQL JSON-path lookup
  for all three stored proposal positions, expiry and private-data exclusion.
- Existing commerce route, identity, safety, deduplication and durable inbox tests
  continue to protect authentication, confirmation and provider retries.

Device acceptance: request a meal, change its servings, add a dietary constraint,
open the review link, edit quantities, sign in and review the total. Compare with
the same conversation in the web text input. A real payment remains a separate,
explicit customer action. The Meta test sender is still separate from a pilot
business number and a durable production access token.
