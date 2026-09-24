/**
 * What a customer agrees to before their first Control Room request.
 *
 * DRAFT, AWAITING THE OWNER'S SIGN-OFF (docs/CONTROL_ROOM.md, "What the owner
 * supplies"). The points are the directive's own (§16) in plain words, not
 * legal drafting. Changing them changes the version, and a customer who
 * accepted an earlier version is asked again.
 */
export const CONTROL_ROOM_TERMS_VERSION = "draft-2026-09-24";

/**
 * When the current wording took effect. An acceptance from before this is an
 * acceptance of different words, so eligibility treats it as none. Move this
 * forward whenever the terms change.
 */
export const CONTROL_ROOM_TERMS_EFFECTIVE_AT = new Date("2026-09-24T00:00:00Z");

export const CONTROL_ROOM_TERMS = [
  "NOWWW is not the police, an ambulance service or a fire department. For immediate danger, call 10111 (police) or 10177 (ambulance) first. You never need NOWWW, or to pay anything, to call them.",
  "Control Room sends your request to private responder organisations that cover where you are. It is not guaranteed that one will accept, and you are told straight away if none has.",
  "You see the fee before you ask. You are never charged more than the fee you agreed to.",
  "Only the organisation that accepts sees your exact location and your first name, and only while the request is open. Every time they open it is recorded.",
  "Your calls with the responder go through a NOWWW line, so neither of you sees the other's number.",
  "False or malicious requests may lead to your access being removed.",
] as const;
