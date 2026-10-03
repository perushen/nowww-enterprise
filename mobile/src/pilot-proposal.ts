/**
 * How a pilot proposal merchant is named to customers, in one place.
 *
 * A pilot proposal is a business listed so it can see its own storefront
 * before it agrees to supply (`Vendor.proposalOnly`). Its prices are
 * indicative and it cannot take an order. It was described six different
 * ways across the site ("Pilot preview", "Preview only", "Proposal
 * storefront", "listed as a proposal", ...), so a customer could not tell
 * whether two labels meant the same thing. Every screen and channel now uses
 * these words; tests/pilot-proposal.mts fails if the old ones come back.
 *
 * No server imports: the website, the API and WhatsApp all read this file,
 * and the mobile app keeps a copy (mobile/src/pilot-proposal.ts) that the
 * same test holds equal.
 */

/** The name of the thing, on its own: badges, headings, step labels. */
export const PILOT_PROPOSAL = "Pilot proposal";

/** A badge or tag beside a merchant or product. */
export const PILOT_PROPOSAL_TAG = "Pilot proposal · ordering unavailable";

/** One merchant, explained in a sentence. */
export function pilotProposalNote(merchant: string) {
  return `${merchant} is a pilot proposal: its prices are indicative and it can't take orders on NOWWW yet.`;
}

/** Above a pilot proposal's own catalogue. */
export const PILOT_PROPOSAL_STOREFRONT =
  "This catalogue is a pilot proposal for the merchant to review. Prices and availability need the merchant's confirmation, and no payment or delivery can be requested here.";

/** When somebody tries to add to a basket or order from one. */
export const PILOT_PROPOSAL_NO_ORDERS = "This is a pilot proposal. Ordering isn't available yet.";
