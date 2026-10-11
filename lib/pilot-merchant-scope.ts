/** Discovery scope only: never approves a merchant or alters historical orders. */
export const PILOT_MERCHANT_IDS = ["vendor_freshstop_umkomaas", "vendor_foodlovers_proposal"] as const;

/** Public site contains only these two merchants. Broader synthetic fixtures
 * are available only in the test runtime, never through a production flag.
 */
export function pilotMerchantScopeEnabled() {
  return !(process.env.NODE_ENV === "test" && process.env.NOWWW_PILOT_MERCHANT_SCOPE === "all");
}

export function pilotMerchantVisible(vendorId: string) {
  return !pilotMerchantScopeEnabled() || PILOT_MERCHANT_IDS.some(id => id === vendorId);
}

/** Conjoined with approval, stock and explicit ID predicates by callers. */
export function pilotMerchantWhere(): { id?: { in: string[] } } {
  return pilotMerchantScopeEnabled() ? { id: { in: [...PILOT_MERCHANT_IDS] } } : {};
}
