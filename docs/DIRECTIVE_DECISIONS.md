# Directive: the items that need the owner's decision

`docs/PRODUCT_DIRECTIVE.md` asks for four things that are not safe to build
without a decision, because each changes money movement, collects sensitive
personal information, or depends on a partner or provider nobody has
chosen yet. Everything else in the directive is being built in small, proven
steps (see "Directive progress" in `docs/HANDOVER_MASTER_PROMPT.md`).

Each item below says what the directive asks, what exists today, what it
would touch, and a recommendation you can answer yes or no to.

---

## 1. One basket across several merchants (§9)

**Asked:** "Get me everything for a curry for 12", split across the stores
that stock each ingredient, reviewed as one plan, then ordered.

**Today:** checkout takes one merchant at a time, and
`lib/agent-commerce.ts` refuses more on purpose: *"Checkout supports one
merchant and category at a time."*

**Two ways to build it:**

| | A. One plan, one checkout per store | B. One payment for everything |
| --- | --- | --- |
| What the customer sees | Noah's plan grouped by store, each with its own subtotal, fee and time; "Pay Store 1", then "Pay Store 2" | One "Pay R___" |
| Money path | **Unchanged.** Each store is an ordinary order | **Changes.** One card charge split across stores; a refund or a store that cannot fill becomes a partial refund |
| Risk | Low; honest about being several orders | High; touches payouts, refunds and reconciliation |
| The directive allows it | Yes: "If a true multi-merchant transaction is not yet technically supported, implement a transparent orchestration layer and clearly label the current limitation." | Yes, later |

**Recommendation: A for the pilot, B after it.** A gives the planning and the
one review screen now, without touching the money path during the one period
when every payment is being watched by hand.

**Built as A, 24 September**, when the owner asked for "a braai for 10,
halaal, with dessert" and "mutton bunnies for 4" to become a basket.
- Noah plans the whole meal across up to three stores.
- Each store is shown on its own with its own subtotal and its own "Put
  these in my basket", and each is paid as an ordinary order. The payment
  side is unchanged.
- See `lib/meal-plans.ts`.

B (one payment for everything) is still a later decision.

---

## 2. Noah remembering the customer (§11)

**Asked:** remember preferences (diet, spice, household size, saved places,
usual orders), with consent, and let the customer see, change, export and
delete it.

**Today:** nothing. It needs a new table and a new screen.

**The POPIA point that changes the scope.** Two things on the directive's
list are *special personal information* under POPIA section 26, which needs
explicit consent and a stated reason before it may be stored at all:

- **"Allergies"** is health information.
- **"Halal"** records a religious belief.

**Recommendation.** Build v1 with only what the customer types in themselves:
- household size
- spice level
- vegetarian or not
- saved places
- favourite stores

Include "What do you remember about me?", edit, delete and export controls.
Keep allergies and religious diet out of v1 until the privacy notice covers
them and explicit consent is designed. Nothing is inferred from orders
without the customer turning it on.

**Decision needed:** approve that v1 scope? Also, who signs off the privacy
notice wording? That can be the owner or an adviser.

---

## 3. Control Room (§16)

**Asked:** a paid, verified private safety service, covering:
- ID-verified customers
- private security, medical and roadside partners
- an operator console with case queues, audit and fees

**Today:** the free public part is done. The emergency numbers (10111, 10177,
112) show on support and in Noah without sign-in, payment or signal, and
Noah answers danger before anything else. Nothing of the private service
exists.

**What it depends on, none of which code can supply:**
- an ID-verification provider
- response partners (private security in South Africa must be
  PSIRA-registered)
- operators on shift for as long as the service is advertised as available
- fee terms
- legal review

A safety service that promises help and cannot deliver it is worse than
none.

**Recommendation:** not in the pilot. Keep the free emergency path, which is
what the directive says must never wait on payment. Start the partner and
legal conversations now; the build follows the first signed partner.

**Decided 24 September:** build it live. The owner onboards responder
organisations region by region, with:
- logins and a dashboard for their staff
- masked calls
- ID-verified, paid customers

Built as `docs/CONTROL_ROOM.md` describes. The fee is not yet charged:
that is the one remaining money decision, set out there.

---

## 4. Noah searching the web (§6)

**Asked:** Noah answers from the web, and says what he found there versus what
NOWWW can do.

**Today:** Noah runs on Vertex with no search. Asked to fill a "found on the
web" section without one, a model makes things up, which the directive
forbids.

**What it needs:** a search provider. Grounding with Google Search on Vertex
is the nearest fit. It is billed per request, so this is a cost decision
before a code one. No key would be pasted anywhere: it would be a server
environment variable, named when you decide.

**Recommendation:** after the pilot. It adds cost and a new way to be wrong
exactly when the pilot needs Noah to be dull and reliable. Until then Noah
should say plainly that he cannot search the web, and now he does:
- his instructions say he has no web access and must never claim to have
  searched or checked anything
- a question needing live information (weather, news, traffic, prices
  elsewhere) is answered with the server's own sentence about that limit
- general knowledge is labelled "not checked on the web"

This has not been tested against the live model yet. That needs Vertex.

**Decision needed:** agree it waits?

---

## 5. Noah on WhatsApp knowing who is writing

**Asked:** Noah on WhatsApp, which is where South Africa already is.

**Today:** built, and on as soon as Meta is set up (`docs/PILOT.md`,
"Switching on Noah on WhatsApp"). It does what the website does for somebody
not signed in:
- the emergency numbers first
- what is listed, at NOWWW's prices
- a link to review and pay

It reads nothing from any account, and nothing is ordered in the chat.

**Why it stops there.** WhatsApp proves which number sent a message, not
who holds that number now. South African numbers are recycled. If a number
alone could read "your order" or spend "your credit", the next holder of a
recycled number would inherit the account without doing anything.

**Two ways to go further:**

| | A. Code first | B. Number is enough for reading |
| --- | --- | --- |
| Order status in WhatsApp | After a one-time code sent to the number, valid for an hour | Straight away for a number matching an account |
| Ordering in WhatsApp | After the same code, with an explicit yes to a named order | Still needs the code |
| Risk | A code step every hour | A recycled number sees the previous owner's order status |
| Needs | An approved authentication template in Meta; the code rail is written | Nothing more |

**Recommendation: A**, and only after the pilot's first real orders. Order
status is not needed in WhatsApp while the tracking link works. The code step
is what makes ordering from the chat safe later.

**Decided 24 September, for Control Room:** the owner asked for every
Control Room feature to work through Noah on WhatsApp. It is built with a
stricter version of A:
- the code is shown to the signed-in account holder, who sends it to Noah
  (not sent to the number, which a recycled number's new holder would
  pass)
- the link lasts 90 days
- a linked number acts only for Control Room

Order status and ordering in the chat remain unbuilt, and are still this
decision. See `docs/CONTROL_ROOM.md`, "On WhatsApp".

---

## Answering

A one-line reply covers all five: for example, *"1 A yes, 2 yes, 3 agreed,
4 agreed, 5 A after the pilot"*.
