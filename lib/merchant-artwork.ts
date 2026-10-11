/** Official merchant marks are decorative catalogue fallbacks, never stock or participation evidence. */
export const MERCHANT_ARTWORK: Record<string, { logoUrl: string; logoOnDark: boolean; placeholderUrl: string }> = {
  vendor_foodlovers_proposal: { logoUrl: "/logos/foodlovers-tile.svg", logoOnDark: true, placeholderUrl: "/logos/foodlovers-tile.svg" },
  vendor_freshstop_umkomaas: { logoUrl: "/logos/freshstop-tile.svg", logoOnDark: true, placeholderUrl: "/logos/freshstop-tile.svg" },
};
export function merchantArtwork(id: string) { return MERCHANT_ARTWORK[id]; }
