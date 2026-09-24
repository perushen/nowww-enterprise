# Control Room: asking for help the way you ask for a ride

The owner's direction (24 September), answering decision 3 in
`docs/DIRECTIVE_DECISIONS.md`:

- **Live.** Responder organisations use their own logins and a dashboard:
  - ambulance services
  - towing
  - police
  - security

  The owner onboards them region by region.
- **Masked calls.** The customer and the responder can call each other
  without either seeing the other's number.
- **ID-verified and paid.** Only a signed-in customer whose identity has
  been checked may request, and the fee is shown and agreed before the
  request goes out.

The directive's §16 is the specification. This file says how it is built
here, and what must stay true however it changes.

---

## What the customer sees

It reads like booking a ride:

1. **I need help.** One button on the home screen, on Noah, and in Safety &
   Assistance.
2. **Are you in immediate danger?** If yes, "Call 10111" and "Call 10177"
   are the first things on screen, as large Call buttons. They stay on every
   screen after that, at every state, whatever the request is doing.
3. **What help?** Police, ambulance, fire, security, roadside or towing,
   welfare check. One tap each.
4. **Where?** The phone's location, confirmed on a map, or typed.
5. **Anything to add?** A short description. Optional.
6. **Review.** The service, the place, the fee as the responder set it, and
   what is and is not included. Then **Request help**.
7. **Live status**, like a trip:

   | State | What the customer reads |
   | --- | --- |
   | Case submitted | "Sent to responders near you." |
   | Responder accepted | "[Organisation] has accepted. They are getting ready." |
   | En route | "On the way." |
   | Arrived | "They are there." |
   | Unable to dispatch | "No responder has accepted yet. Call 10111 now." |

   There's also a **Call** button to reach the responder, through the masked
   line, as with a driver.

"Help is on the way" is never shown until a responder has actually accepted.
That is the directive's rule, and the reason a status comes only from a
responder's own action.

## What a responder sees

Each organisation (a name, the services it provides, the area it covers) has
members who sign in with an ordinary NOWWW account. Being a member of an
approved organisation is what opens `/responder`. A member sees:

- **The queue.** Open cases for the services their organisation provides,
  inside the area it covers, oldest first, with a timer since submission.
  Each shows the kind of help, the urgency, the distance and the customer's
  first name.
- **Accept.** The first organisation to accept gets the case, and it
  disappears from everyone else's queue. This is the same rule as a ride
  offer.
- **Status.** En route, then arrived, then closed with a reason.
- **Call the customer**, through the masked line.
- **The exact location**, but only once the case is accepted, and only to
  the organisation that accepted it. Before that, a queue shows the distance
  and the suburb, never a pin.

## What the operator (admin) does

- Onboards organisations: name, services, the area covered (a centre and a
  radius), the fee for each service, and the PSIRA number for security.
  Then approves or suspends them.
- Adds members to an organisation.
- Verifies customers' identity from the documents they upload (an ID and a
  selfie). This is the same review drivers get.
- Sees every case, and the ones nobody has accepted first.

## Rules that do not bend

1. **The official numbers never wait.** They stay on every screen, and they
   need no sign-in, payment, verification or signal.
2. **No false comfort.** A state is shown only when it is true. If nobody
   accepts within the acknowledgement window, the customer is told so
   plainly, with the official numbers.
3. **Eligibility is checked on the server.** A request from someone who is
   not signed in, not ID-verified, or who has not accepted the service terms
   is refused by the API, not only hidden by the screen.
4. **Location is shared only with the organisation that accepts, and only
   while the case is open.** Every time anyone reads a case, the read is
   written to its event log.
5. **Every change is an event.** Cases have an append-only timeline: who did
   what, when, and from which state. Nothing is edited after the fact.
6. **No phone number is shown to the other side.** Calls go through the
   masked line. Numbers never appear in a list response or a log.

## What the owner supplies

| What | Why | Where |
| --- | --- | --- |
| Responder organisations, their areas and fees | Nobody can be dispatched without them, and fees are theirs to set, never invented | Admin → Control Room |
| `NOWWW_CONTROL_ROOM_ENABLED=true` | The switch. Off by default, so the button never appears before a responder is ready | Vercel |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `NOWWW_VOICE_NUMBER` | The masked line: Twilio calls both sides from a NOWWW number | Vercel |
| Safety-service terms and privacy notice | Customers must accept them before requesting. The wording needs sign-off | Owner or adviser |

## Built so far (24 September)

| Part | Where | Proven by |
| --- | --- | --- |
| Rules: states, eligibility, coverage, quote, what each side may see | `lib/control-room.ts` | `tests/control-room.mts` |
| Requests, accept (first wins), updates, cancel, location reads logged | `lib/control-room-cases.ts`, `/api/control-room`, `/api/responder` | `tests/integration/control-room-postgres.mts`, on PostgreSQL |
| Operator: organisations, staff, identity checks, ending a stuck case | `lib/control-room-admin.ts`, `/api/admin/control-room` | the same integration file |
| Masked calls through Twilio | `lib/voice/masked-call.ts` | `tests/masked-call.mts`, plus the integration file |
| Customer screens: `/help`, `/help/[id]`, `/help/verify` | `components/control-room/` | Chromium, end to end, on a phone-sized screen |
| Responder dashboard `/responder` and operator page `/admin/control-room` | the same | the same run |
| Entry points: Safety & Assistance, and under Noah's emergency numbers | `ControlRoomEntry`, shown only when switched on | the same run |

Several guards were tested by breaking them on purpose, and each time a
test failed:
- a second responder accepting the same case
- the system marking a case accepted
- a responder calling a customer who said it is not safe to talk

## On WhatsApp, through Noah

Everything above also works in a WhatsApp chat with Noah, using the same
server rules.

1. **Link once.** On `/help/verify`, a verified customer taps **Link
   WhatsApp**. They see a code such as `LINK 7K3M9Q` and an Open WhatsApp
   button that types it for them.
   - Sending the code links that number to the account for 90 days
     (`NOWWW_WHATSAPP_LINK_DAYS`).
   - The code works only once, lasts ten minutes, and only its hash is
     stored.
   - Guesses are limited to five per ten minutes.
   - Linking a new number unlinks the old one, and UNLINK undoes it.

   *Why the code goes this way:* WhatsApp proves which number wrote, not
   who holds it now. A code sent *to* the number would be passed by
   whoever has a recycled number. A code shown to the signed-in account
   holder is not.
2. **SOS** starts a request, asking the website's questions one per
   message:
   - danger
   - how soon
   - which help, by number
   - where: a WhatsApp location pin, or a typed address that is looked up
     and confirmed
   - safe to phone
   - a note
   - the fee

   Then **YES** sends it. Every prompt opens with 10111 and 10177. STOP
   ends it with nothing requested. Words that would normally trigger the
   safety answer, such as "a man with a gun is at the gate", stay part of
   the request.
3. **Updates arrive by themselves** when the responder accepts, is on the
   way, arrives or closes the case. After that, the customer can reply:
   - **CALL** for a masked call
   - **STATUS**
   - **CANCEL**, which asks for a YES first so one stray word cannot call
     off help
4. **Responders are alerted on WhatsApp** when a request arrives in their
   area, through an approved message template (below). The alert names the
   suburb, never the street.
5. **Danger words from a linked number** get the official numbers first,
   then "For a private responder near you as well, reply SOS."

**The message template to submit in Meta** (WhatsApp Manager → Message
templates):
- Name: `control_room_new_request`
- Category: Utility
- Language: English
- Body, four variables:

  > New NOWWW Control Room request: {{1}} ({{2}}) in {{3}}. Reference
  > {{4}}. Open your NOWWW responder dashboard to accept.

Once approved, set `WHATSAPP_RESPONDER_TEMPLATE=control_room_new_request`.
Also set `NEXT_PUBLIC_WHATSAPP_NUMBER` to the business number, digits only,
so the Open WhatsApp button works.

**Known limit.** If nobody accepts, the customer is told up front to call
10111 or 10177 after about 90 seconds. WhatsApp does not send a separate
"nobody has accepted" message at that moment. The website's status page
does show it.

Proven:
- `tests/integration/whatsapp-control-room-postgres.mts`, 7 tests on
  PostgreSQL through the real turn handler. The tests failed when a used
  code was allowed again, and when the safety check was run before an
  in-progress request.
- A full run: website, signed webhooks and the responder dashboard, with
  Meta, Twilio and the map service stood in for.

## Not built yet, in the order it matters

1. **Taking the fee.** The fee is shown and agreed before asking, and it is
   recorded on the case, but it is **not charged**. How and when to charge
   changes money movement, so it needs the owner's decision first:
   - (a) charge when a responder accepts, or
   - (b) charge before the request goes out.

   **Keep `NOWWW_CONTROL_ROOM_ENABLED` off until this is done,** or agree
   in writing with each organisation that the pilot is free to customers.
2. **Telling a responder a request has arrived** when the dashboard is not
   open. This is done on WhatsApp once the template above is approved.
   Until then, the dashboard checks every 5 seconds and shows the count in
   the browser tab.
3. **The mobile app screens.** Today the app keeps its existing emergency
   numbers, and Control Room is web only.
4. **Trusted contacts, discreet mode, evidence uploads, and the
   organisations' payouts.** All are in §16, and none is started.
