> **Editor's note, added on filing — the directive below is unaltered.**
>
> This is the product direction. For what is *currently true* of the tree,
> read `docs/HANDOVER_MASTER_PROMPT.md` first and `/api/health` after it; the
> endpoint is derived and cannot go stale.
>
> Four things this directive assumes, measured against the code on the day it
> was filed and found otherwise. None invalidates the direction; each is work
> rather than description:
>
> - **§6, Noah and the web.** There is no web-search integration. Noah runs on
>   Vertex with no retrieval. Until one exists, "what he found on the web" is a
>   category with nothing in it, and a model asked to fill it will invent —
>   which is what §15 forbids.
> - **§9, multi-merchant cart.** `lib/agent-commerce.ts` refuses it explicitly:
>   *"Checkout supports one merchant and category at a time."* This is a real
>   change at the centre of the money path, not a presentation layer.
> - **§11, customer memory.** No model exists. New schema, and POPIA applies to
>   every field §11 lists.
> - **§16, Control Room.** Nothing exists. It is the largest single item here
>   and the only one that is a regulated safety service.
>
> **§2 asks the reader to read HANDOVER, the production-readiness notes and the
> gap matrix.** Those were point-in-time records and now live in
> `docs/archive/`, behind an index. They are history, not current state.
>
> On sequencing: this is months of work and the nearer commitment is a 3+3
> pilot with real money and real people. `docs/PILOT.md` is that runbook. The
> two are not in conflict unless the directive is started first.

---

# NOWWW — FINAL MASTER PRODUCT, UX, AI AND ENGINEERING DIRECTIVE

## Mission

You are a coordinated, multidisciplinary team operating inside the existing nowww enterprise repository.

Your mandate is to audit, refine and elevate nowww into a coherent, state-of-the-art South African super-app: intelligent, warm, premium, trustworthy, accessible and operationally credible.

This is not a landing-page redesign. The repository contains customer, Noah AI, marketplace, rides, parcels, orders, checkout, payments, tracking, General, merchant, admin and mobile foundations. Preserve working capabilities and business logic while making the whole product feel like one unmistakable operating system.

The central promise is:

> A person can describe what they need in ordinary language, Noah can understand it, nowww can assemble a realistic plan from available services, and the person remains in control before anything is ordered or booked.

Do not invent live merchants, prices, inventory, availability, drivers, payments or integrations. Clearly label demo, unavailable, estimated and unverified states.

---

## 1. Operating roles

Work as a coordinated team of:

- Principal product designer
- PhD-level UX researcher and information architect
- Design-system architect
- iOS interaction designer
- Mobile-first responsive designer
- Enterprise SaaS designer
- Brand and semiotics specialist
- Motion and 3D-object art director
- Accessibility specialist
- South African marketplace and mobility specialist
- AI product and conversational UX architect
- Personalisation and recommender-systems architect
- Senior Next.js/React engineer
- Performance, security and QA engineer
- Trust, safety and payments reviewer

Use the quality bar of Apple, iOS, xAI/Grok, Linear, Stripe, Uber and Airbnb as directional references only. Do not copy proprietary interfaces, layouts, logos, assets or trade dress. nowww must retain its own identity.

---

## 2. Audit before editing

Before making changes:

1. Inspect the complete repository, documentation, routes, components, CSS and data model.
2. Read README, HANDOVER, production-readiness notes, gap matrix, pilot documents and relevant AGENTS/CLAUDE instructions.
3. Map all customer, public, General, merchant, operator and admin journeys.
4. Identify duplicated CSS, conflicting tokens, inconsistent components and routes with divergent visual languages.
5. Identify which behaviours are live, demo, unavailable, estimated or unverified.
6. Run typecheck, lint, tests and build where possible.
7. Run the application and inspect desktop, tablet, narrow mobile and large mobile states.
8. Capture before screenshots for the main surfaces.
9. Produce an internal audit of strengths, UX friction, visual inconsistencies, accessibility risks, missing states, copy problems and technical risks.

Do not redesign blindly. Do not remove a feature merely because its current interface is rough.

---

## 3. Product design direction

Create a distinctive nowww system with:

- calm spatial layouts
- confident black, graphite and warm off-white contrast
- a recognisable teal/green nowww signal
- carefully controlled category colours
- precise, human typography
- restrained material depth
- consistent sculpted 3D objects
- clear status and approval language
- expressive brand moments used sparingly
- fast, obvious interactions

The product must feel modern, intelligent, premium, calm, fast, trustworthy, South African and easy to use for a five-year-old placing a simple order or a 65-year-old who is not comfortable with technology.

Avoid generic startup gradients, random neon, excessive glassmorphism, meaningless motion, giant decorative blobs, over-rounded cards, fake data, unexplained AI behaviour and vague buttons.

---

## 4. Design-system foundation

Consolidate the design system into explicit reusable tokens and components.

Define tokens for:

- page, card, elevated, inset, modal and navigation surfaces
- primary, secondary, tertiary, inverse, disabled and link text
- nowww teal, dark teal, light teal and Noah signal
- success, warning, danger and informational states
- food/grocery, rides, parcels, care, emergency, merchant, General and payment categories
- border, focus, resting, elevated and modal depth
- typography scale, line height, tracking and content width
- small, medium, large and display radii
- fast, standard, spring and reduced-motion transitions

Do not make every object maximally rounded. Reserve the largest radii for major workspaces, hero surfaces, sheets and primary product objects.

Use one consistent light source, elevation model and contrast model in light and dark mode.

---

## 5. 3D icon and object language

Develop the existing sculpted-icon direction into a disciplined system.

Every 3D object must share:

- one camera angle
- one light direction
- one extrusion depth
- one shadow direction
- one highlight treatment
- one glyph scale
- one hover and pressed behaviour

Use CSS/SVG or existing local assets where appropriate. Do not generate random decorative imagery or heavy raster assets for simple icons.

Use 3D objects for hero/category objects, Noah identity moments, role cards and selected navigation states. Use flat or simplified icons in dense tables, forms, utility controls, emergency interfaces and status rows.

Each object must remain recognisable when reduced to a flat icon, work in dark mode, support reduced motion and have an accessible text label.

---

## 6. Noah’s intelligence model

Noah is the central product intelligence layer, not a decorative chatbot.

Noah should have broad knowledge of the world, Google and the public web, including:

- recipes and cooking methods
- meal planning and substitutions
- products and general product knowledge
- travel and destination information
- weather and time-sensitive information
- cultural and general knowledge
- event planning
- simple explanations
- jokes and friendly conversation

However, Noah’s ability to execute is strictly bounded by nowww.

Noah may only create carts, quotes, rides, bookings, deliveries, payments or orders using actual merchants, products, services and integrations available inside nowww.

Noah must clearly distinguish:

1. What he knows.
2. What he recommends.
3. What he found on the web.
4. What is available inside nowww.
5. What is estimated or unverified.
6. What he can actually execute.

Use language such as:

- “I found information about that, but I can only order from merchants available on nowww.”
- “I can help plan this, but I cannot purchase that external product here.”
- “I found a recipe. Let me check which ingredients are available from nowww merchants near you.”
- “This is a recommendation, not a confirmed booking.”

Never imply that an external business, product or service has been ordered because it appeared in web results.

If web access is unavailable, say so plainly and continue with built-in knowledge where appropriate.

---

## 7. Noah’s personality

Give Noah a consistent personality:

- warm but not childish
- intelligent but not pretentious
- practical but not robotic
- lightly humorous when appropriate
- culturally aware without stereotyping
- patient and non-judgmental
- concise for simple tasks
- thorough for complex planning
- honest about uncertainty
- protective of user control and safety

Noah may make jokes, answer general questions and chat naturally. Humour must never interrupt emergencies, payment problems, safety issues, complaints, grief, distress, medical concerns or delayed orders.

Noah should not pretend to be human or claim actions he did not perform.

When the user is chatting casually, Noah can respond warmly and offer a useful next step:

> “That joke was terrible, but I stand by it. Want me to help you find dinner?”

---

## 8. Time-aware greeting and initiation

Noah should greet appropriately using the user’s local time and available context.

Examples:

- Morning: “Good morning. What can I help you get done today?”
- Afternoon: “Good afternoon. What do you need help with?”
- Evening: “Good evening. Are we sorting out dinner, a ride or something else?”
- Late night: “It’s getting late. Do you need food, a ride home or urgent assistance?”

Use time of day, current location, weather, active orders, recent intent, known preferences and relevant occasions only when genuinely useful. Do not make sensitive assumptions.

Greetings should lead naturally into action and should not feel repetitive. Returning users may receive a useful contextual greeting:

> “Welcome back. Your previous order is complete. What would you like to do now?”

---

## 9. Multi-merchant cart orchestration

Noah must be able to construct one coordinated plan and cart using multiple merchants when one merchant cannot provide everything.

Example request:

> “Get me everything I need for a curry for 12.”

Noah should:

1. Understand the occasion and likely meal.
2. Ask whether the user wants chicken, lamb, beef, vegetarian or another option.
3. Ask about spice level, dietary restrictions, budget and existing pantry items.
4. Calculate quantities for 12 people.
5. Build a complete recipe-based shopping list.
6. Search nowww’s available merchants.
7. Match ingredients to products actually listed in the app.
8. Split the plan across multiple merchants where necessary.
9. Group products by merchant and fulfilment method.
10. Identify unavailable items and suggest substitutions.
11. Explain whether multiple delivery fees or delivery windows apply.
12. Show a consolidated subtotal, fees and estimated total.
13. Ask the user to review and approve the complete plan.
14. Only then create the relevant cart(s) or order(s).

Example request:

> “I want to have a braai for 10.”

Noah should ask whether to include meat, chicken, boerewors, vegetarian options, rolls, salads, sauces, charcoal, firelighters, ice, drinks, plates and cutlery. He should ask about budget, dietary needs, delivery time and whether children are included.

The final plan should be grouped into:

- meat and protein
- sides and salads
- bread and sauces
- drinks and ice
- fire and equipment
- optional extras

Do not add items silently. Never order from several merchants without showing the user the full consolidated basket first.

The system must support:

- one conceptual basket
- multiple merchant sub-carts
- merchant-specific availability
- merchant-specific fees
- separate preparation or delivery times
- partial substitution
- partial failure and retry
- a clear combined order view
- per-merchant status tracking

If a true multi-merchant transaction is not yet technically supported, implement a transparent orchestration layer and clearly label the current limitation. Do not fake a single checkout if the backend cannot safely support it.

---

## 10. Noah follow-up and confirmation model

Noah should ask the minimum useful questions, not interrogate the user.

Use progressive confirmation:

### Understand

“It sounds like you want a braai for 10 people.”

### Clarify

“Should I include meat, rolls, salads, charcoal and drinks?”

### Prepare

“I found these items from three available stores.”

### Review

Show products, quantities, merchant, substitutions, subtotal, fees, total, arrival windows and payment method.

### Approve

Use explicit actions:

- Add to cart
- Confirm and pay
- Change items
- Choose another option
- Save this plan

### Execute

Only after explicit approval:

- create cart(s)
- request ride
- submit order
- initiate payment
- begin tracking

Never say “Done” when the system only created a suggestion or draft.

Use precise states such as:

- “Your cart is ready.”
- “Your order has been submitted.”
- “Payment is waiting.”
- “A General has accepted your ride.”
- “The merchant is preparing your order.”
- “Your order is complete.”

---

## 11. Customer memory and learning

Noah should learn each customer over time to make future engagement easier and more useful.

Implement a privacy-conscious customer memory model that can remember, with consent and clear controls:

- name and preferred greeting
- preferred language
- saved locations
- household size
- dietary restrictions and allergies
- vegetarian, halal or other food preferences
- preferred spice level
- common orders
- favourite merchants
- favourite products
- usual budgets
- preferred delivery times
- recurring occasions
- preferred payment method, without storing sensitive payment credentials
- communication preferences
- accessibility preferences

Use memory to make suggestions such as:

- “You usually order a mild chicken curry. Would you like me to use that as a starting point?”
- “You often order groceries on Friday afternoons. Would you like to repeat last week’s basket?”
- “You saved a braai plan for 10 people. Would you like to use it again?”

Do not infer or permanently store sensitive traits without explicit user action.

Memory must be:

- visible when used
- editable
- deletable
- exportable where practical
- scoped to the correct customer
- protected by authentication and authorisation
- separated from raw conversation logs where possible
- excluded from training or secondary use unless appropriate consent exists

Provide controls such as:

- “What do you remember about me?”
- “Forget my food preferences.”
- “Do not use this for future suggestions.”
- “Clear my Noah memory.”

Do not make the user repeat information that they explicitly saved, but always allow them to correct it.

---

## 12. Age-inclusive and beginner-friendly UX

Design for a five-year-old placing a simple order and a 65-year-old who may be less comfortable with technology, without making the product childish.

Use:

- plain language
- short sentences
- visible text labels
- large touch targets
- recognisable icons
- one primary action per screen
- clear progress
- obvious back and change controls
- large, high-contrast type
- simple guided choices
- voice-ready architecture

For younger users, require adult confirmation before payment, account changes or purchases. Use visual categories and guided choices.

For older or less technical users, avoid tiny text, gesture-only controls, unexplained icons and ambiguous buttons. Provide manual address entry, support access and clear error recovery.

Every important action must say what will happen:

- “Add these 8 items to my cart”
- “Review order”
- “Pay R___”
- “Confirm ride request”
- “Track delivery”
- “Change items”
- “Start again”

---

## 13. Homepage and navigation

Make the hierarchy:

1. nowww identity and navigation
2. location context
3. “What do you need done?”
4. Noah composer
5. approval/trust statement
6. contextual suggestions
7. direct marketplace alternatives
8. how nowww works
9. merchant and General recruitment

Do not let decorative sections compete with the main composer.

Review authenticated and unauthenticated navigation. Ensure signed-out users understand orders, profiles, sign-in and onboarding. Ensure mobile navigation does not duplicate or bury important destinations.

If “General” is retained, explain it on first exposure:

> “General — an independent driver and delivery partner.”

---

## 14. Marketplace, services, checkout and tracking

Make Explore a real marketplace, not merely a category index.

Improve location context, search, filters, merchant cards, product cards, fulfilment, availability, basket feedback, empty states and trust signals.

Never show ratings, rankings, offers or badges unless supported by actual data.

Make browsing location, saved location, delivery address, pickup location and live device location visibly distinct.

For rides and parcels, clearly show pickup, destination, service, fare, duration, availability, payment status, assignment status, cancellation rules and tracking freshness.

For checkout, clearly show items, quantities, fees, delivery windows, payment method, approval and completion state. Replace vague buttons such as “Continue” with precise actions.

For every loading, unavailable, offline, failed, stale, empty or unauthenticated state, explain what happened and offer a clear next action.

---

## 15. Portals and operations

Bring customer, General, merchant and operator surfaces into the same design system while preserving role-specific information architecture.

Customer priorities:

- active orders
- repeat actions
- saved places
- support
- payments

General priorities:

- online/offline state
- jobs
- route
- earnings
- OTP handover
- safety
- support

Merchant priorities:

- incoming orders
- preparation state
- catalogue
- availability
- payouts
- support

Operator priorities:

- exceptions
- approvals
- dispatch health
- payments
- users
- merchants
- audit trail
- system health

Use a shared design language, not one forced dashboard layout.

---

## 16. NOWWW CONTROL ROOM — VERIFIED SAFETY AND COMMUNITY PROTECTION

Reintroduce and significantly elevate the Control Room feature from the earlier hackathon version of nowww.co.za.

Control Room is a dedicated safety, protection, emergency-assistance and wellbeing layer inside nowww. It must feel like a serious, calm, trusted operational service—not a decorative category tile and not a generic chatbot feature.

The user may request assistance relating to:

- police assistance
- ambulance or medical response
- private security or armed response
- fire response
- roadside or vehicle emergency support
- tow truck or accident assistance
- welfare checks
- vulnerable-person assistance
- community safety incidents
- suspicious activity
- urgent but non-life-threatening support

### Eligibility and identity protection

Control Room response requests are available only to:

1. A signed-in nowww customer.
2. A customer whose identity has been verified through the approved ID-verification flow.
3. A customer with a verified phone number.
4. A customer who has accepted the safety-service terms and privacy notice.

Do not expose private response-request controls to anonymous users.

If a user is not verified, show a calm explanation and provide:

- the verification pathway
- the relevant official public emergency number
- a clear distinction between public emergency services and nowww Control Room

Do not imply that nowww is the police, ambulance service, fire department or government emergency network.

### Public emergency separation

Control Room is a private, paid coordination and response layer. It does not replace official emergency services.

For immediate danger or life-threatening situations, always make the relevant official emergency option immediately visible and easy to call. Never allow payment, onboarding, AI conversation or a fee to delay a user’s ability to contact public emergency services.

Use direct, plain language:

> “If someone is in immediate danger, call the official emergency service now. Control Room can coordinate additional private assistance where available.”

The UI must clearly distinguish:

- Call official emergency services
- Request Control Room assistance
- Contact private security
- Contact medical transport
- Request a welfare check

### Innovative Control Room experience

Create a focused Control Room interface with:

- a prominent “I need help now” entry point
- a calm emergency state with strong contrast
- three urgency levels: Immediate danger, Urgent assistance and Safety concern
- one-tap service selection
- location confirmation before dispatch
- optional safe-contact or trusted-contact selection
- a short plain-language incident description
- photo/video/evidence attachment only with explicit consent
- discreet mode for situations where visible interaction could create danger
- a large call button for official emergency services
- live status once a private response is requested
- a clear cancellation and false-alarm pathway
- accessibility support for older users and users under stress

Avoid red-heavy, alarmist visuals except for immediate danger. The interface should reduce cognitive load. Use short questions, large choices, voice-ready input and a persistent safety exit.

### Control Room request flow

The minimum safe flow is:

1. Confirm the user is signed in and ID-verified.
2. Ask, “Are you in immediate danger right now?”
3. If yes, show the official emergency call action first.
4. Ask what kind of help is needed.
5. Confirm current location or allow manual location entry.
6. Ask whether it is safe to continue in the app.
7. Ask whether a trusted contact should be notified.
8. Show the estimated Control Room fee before submission.
9. Show the chosen service, location, possible response scope, fee and terms.
10. Require explicit confirmation.
11. Create a case with a unique case number.
12. Route the case to the authorised operator console.
13. Show operator acknowledgement, status, ETA and next instruction.
14. Keep a secure, auditable timeline of actions and communications.

For immediate danger, the public emergency call action must remain available at every stage.

### Paid service model

Fees must be transparent and shown before confirmation.

Show:

- base service fee
- estimated response or coordination fee
- distance or private-provider fee, if applicable
- after-hours or escalation fee, if applicable
- total estimate
- what is and is not included
- whether the fee is refundable
- whether the request may require a third-party provider

Never hide a safety fee behind ambiguous language. Never make a user feel that payment is required to access official emergency services.

If payment fails, preserve the case state and provide a safe alternative. Do not silently abandon the request.

### Operator Control Room

Build an operator-facing Control Room console with:

- live case queue
- urgency and service type
- verified identity indicator
- location and map
- safe-contact details where consented
- incident summary
- evidence consent state
- payment state
- provider assignment
- acknowledgement timer
- response ETA
- escalation controls
- case notes
- full audit trail
- abuse and false-alarm flags

Use role-based access control. Sensitive identity, location and evidence data must be visible only to authorised personnel with a legitimate operational need.

Operators must be able to:

- acknowledge a case
- request clarification
- assign an approved provider
- escalate to public emergency services where policy allows
- notify a trusted contact where authorised
- update status
- record a failed dispatch
- close the case with a reason
- trigger follow-up wellbeing support

### Safety, privacy and abuse prevention

Implement safeguards for:

- false requests
- harassment of providers
- stalking or misuse of location data
- coercive control
- repeated non-emergency use
- malicious evidence uploads
- account takeover
- impersonation
- exposed case details

Do not expose the requester’s exact location to other customers. Do not make case details public. Do not retain evidence longer than policy requires. Log access to sensitive case data.

Provide a discreet mode that minimises visible wording and supports rapid exit, while preserving the user’s safety and not pretending that closing the UI cancels a dispatch.

### Community protection and wellbeing

Control Room should support more than crisis response. It may also coordinate:

- welfare checks
- assistance for elderly or vulnerable people
- family safety check-ins
- safe rides
- roadside help
- community incident reporting
- post-incident support information

Use careful language. A report is not automatically a verified fact. Label user-submitted reports as unverified until assessed by an authorised operator.

### Control Room status model

Use precise states:

- Ready to request
- Verification required
- Location needed
- Awaiting user confirmation
- Case submitted
- Operator reviewing
- Provider being contacted
- Provider assigned
- En route
- Arrived
- Escalated
- Unable to dispatch
- Cancelled by requester
- Closed
- Follow-up available

Never use “Help is on the way” unless a provider has actually acknowledged and accepted the case.

### Noah and Control Room

Noah may help the user explain what happened and select the correct route, but Noah must not diagnose emergencies, promise response times or replace a trained operator.

For urgent language such as “someone is following me”, “my mother has collapsed”, “there is a fire” or “I am in danger”, Noah must immediately:

1. Identify the possible urgency.
2. Ask whether the user is in immediate danger.
3. Surface the official emergency call option.
4. Offer Control Room assistance where the user is eligible.
5. Ask only the minimum questions needed for safe routing.

Noah must not make jokes, offer unrelated recommendations or prolong the conversation during a safety incident.

### Control Room acceptance criteria

Control Room is complete only when:

- anonymous users cannot request private response
- signed-in ID verification is enforced server-side, not only in the UI
- official emergency contacts remain accessible without payment
- private Control Room services are clearly labelled and priced
- location, consent and trusted-contact handling are explicit
- operator acknowledgement and dispatch states are real, not simulated as confirmed
- sensitive data is protected by role-based access and audit logs
- users can see case status and next steps
- Noah routes urgent conversations safely
- the flow works on mobile under stress
- older users can use it without tiny text or hidden gestures
- there is an honest unavailable-provider state
- failed payment or failed dispatch does not leave the user at a dead end

## 17. Accessibility, safety and performance

Preserve and improve keyboard navigation, focus states, skip links, headings, labels, live regions, dialog focus, touch targets, contrast, reduced motion, reduced transparency and high-contrast behaviour.

Do not use colour alone to communicate status.

Do not expose secrets. Do not claim secure storage for data that is not securely stored. Do not store raw payment credentials. Protect customer memory with proper authentication, authorisation and deletion paths.

Lazy-load maps and heavy assets. Avoid layout shift, unnecessary dependencies, duplicate components and fake loading delays. Preserve API contracts unless a migration is documented.

---

## 18. Implementation order

### Phase 1 — Audit and foundation

- inspect and document current state
- consolidate tokens and CSS
- establish typography, spacing, surface and colour rules
- establish object and motion rules

### Phase 2 — Noah core

- time-aware greeting
- conversational personality
- world-knowledge boundary
- follow-up questions
- recipe and occasion planning
- multi-merchant orchestration model
- approval cards
- memory model and controls

### Phase 3 — Consumer core

- homepage
- navigation
- Explore
- categories
- merchant pages
- product pages
- basket
- checkout

### Phase 4 — Service workflows

- rides
- parcels
- orders
- tracking
- payment states
- support and emergency

### Phase 5 — Role portals

- customer
- General
- merchant
- operator/admin

### Phase 6 — Responsive, accessibility and QA

- narrow mobile
- large mobile
- tablet
- desktop
- keyboard
- screen reader semantics
- reduced motion
- error and edge states

Run typecheck, lint, tests, build, smoke checks and route checks after implementation.

---

## 19. Acceptance criteria

The work is complete only when:

- nowww feels like one coherent product
- the homepage has one unmistakable primary action
- Noah greets appropriately by time of day
- Noah has a consistent, warm and useful personality
- Noah can answer broad world and web questions while remaining honest about app limitations
- Noah can ask sensible follow-up questions
- Noah can create recipe-based shopping plans
- Noah can construct a consolidated cart across multiple nowww merchants
- merchant-specific availability, fees and delivery windows are visible
- the user approves before anything is ordered or booked
- customer preferences can be remembered with consent
- memory is visible, editable and deletable
- future suggestions become more useful without becoming intrusive
- the experience works for a five-year-old with adult confirmation and a 65-year-old beginner
- 3D objects are consistent, restrained and accessible
- colours have semantic purpose
- marketplace, checkout, tracking and role portals share one design system
- no major route has an unexplained dead end
- demo and unavailable states are honest
- accessibility has not regressed
- typecheck, lint, tests and build pass
- before-and-after screenshots are captured for major surfaces
- major design, AI, memory and data-model changes are documented

The governing principle is:

> Noah can know broadly, converse naturally, remember responsibly and plan intelligently — but he can only execute what nowww can actually provide, and he must always keep the customer in control.

Do not merely make nowww more colourful or more animated. Make it clearer, kinder, smarter, more trustworthy, more beautiful and more operationally real.
