/** Proposal data must never downgrade a merchant's confirmed catalogue. */
export function assertFoodloversProposalTarget(
  vendor: { userId: string; proposalOnly: boolean } | null,
  products: Array<{ vendorId: string; priceConfirmed: boolean }>,
) {
  if (vendor && (vendor.userId !== "user_foodlovers_proposal" || !vendor.proposalOnly)) {
    throw Error("Refusing to overwrite an operational Food Lover's merchant.");
  }
  if (products.some(p => p.vendorId !== "vendor_foodlovers_proposal" || p.priceConfirmed)) {
    throw Error("Refusing to overwrite confirmed or another merchant's products.");
  }
}

/** Missing coordinates mean unlocated; never substitute a town-centre shop. */
export function foodloversProposalPickup(env: Readonly<Record<string, string | undefined>>) {
  const address = env.FOODLOVERS_ADDRESS?.trim();
  const rawLat = env.FOODLOVERS_LAT?.trim();
  const rawLng = env.FOODLOVERS_LNG?.trim();
  if (!address && !rawLat && !rawLng) return { address: "Food Lover's Market — branch not selected" };
  const lat = Number(rawLat), lng = Number(rawLng);
  if (!address || !rawLat || !rawLng || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw Error("Provide the branch address and valid FOODLOVERS_LAT/LNG together.");
  }
  return { address, ...(env.FOODLOVERS_CITY?.trim() ? { city: env.FOODLOVERS_CITY.trim() } : {}), lat, lng };
}
