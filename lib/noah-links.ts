/**
 * Where one of Noah's suggestions leads.
 *
 * Shared by every channel that shows a suggestion -- the web thread renders it
 * as a link, WhatsApp writes it out -- so both take the customer to the same
 * form. It carries a resolved place name into the address fields, never the
 * customer's sentence.
 */

type Suggestion = { type: string; pickupQuery?: string; destinationQuery?: string };

export function actionHref(action: Suggestion) {
  const base = action.type === "RIDE" ? "/ride" : action.type === "DELIVERY" ? "/delivery" : "/explore";
  if (base === "/explore") return base;
  const params = new URLSearchParams();
  if (action.pickupQuery) params.set("pickup", action.pickupQuery);
  if (action.destinationQuery) params.set("destination", action.destinationQuery);
  const query = params.toString();
  return query ? base + "?" + query : base;
}
