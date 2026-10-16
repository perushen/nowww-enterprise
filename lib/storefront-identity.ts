/** Brand pilot catalogues have no selected branch. Legacy IDs keep shared links stable. */
export function storefrontBrandName(id: string, proposalOnly?: boolean): string | null {
  if (!proposalOnly) return null;
  if (id === "vendor_freshstop_umkomaas") return "FreshStop";
  if (id === "vendor_foodlovers_proposal") return "Food Lover's Market";
  return null;
}

/** A shopper's area is context, never evidence that a branch can fulfil an order. */
export function storefrontArea(city: string, location: { label: string } | null): string {
  return location?.label.trim() || city.trim();
}
