/**
 * What NOWWW is not.
 *
 * A safety report must never read as though help is being dispatched. The
 * platform can escalate to an operator; it cannot send an ambulance, and saying
 * otherwise could get someone hurt.
 *
 * In its own module, with no server imports, so the support page can show it
 * without asking the server first. It used to arrive in the /api/support
 * response, which meant the emergency numbers were missing from exactly the
 * screens where somebody might need them: offline, and signed out. The mobile
 * app carries a copy (mobile/src/safety.ts) that tests/support.mts holds equal
 * to this one.
 */
export const EMERGENCY_NUMBERS = [
  { number: "10111", service: "police" },
  { number: "10177", service: "ambulance" },
] as const;

export const EMERGENCY_LINE =
  `If anyone is in immediate danger, call ${EMERGENCY_NUMBERS.map((e) => `${e.number} (${e.service})`).join(" or ")} now.`;

export const SAFETY_NOTICE =
  `NOWWW is not an emergency service. ${EMERGENCY_LINE} This report goes to a NOWWW operator, who may take time to respond.`;
