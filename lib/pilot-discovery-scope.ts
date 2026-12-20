// Display-only scope for the proposed first rehearsal; never used to authorise ordering.
export const NOT_IN_PILOT = "Not in pilot";
export const PILOT_GROCERY_NOTE = "FreshStop rehearsal only";
export const isPilotDiscoveryCategory = (id: string) => id === "grocery";
export const isPilotDiscoveryMerchant = (id: string) => id === "vendor_freshstop_umkomaas";

const pilotSharedCommands = new Set([
  "Home", "Talk to Noah", "Food & groceries", "Groceries", "My orders",
  "Customer portal", "Driver portal", "Merchant portal", "Admin", "Join / sign in",
]);
export const isPilotDiscoveryCommand = (label: string) => pilotSharedCommands.has(label);
