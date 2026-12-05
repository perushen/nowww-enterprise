/** Onboarding config - SA-first, multi-vertical */

/**
 * The pilot runs in Umkomaas. Without it here a store there had to pick the
 * nearest listed city, and merchant listings then named the wrong town.
 */
export const SA_CITIES = [
  "Umkomaas",
  "Scottburgh",
  "Amanzimtoti",
  "Durban",
  "Umhlanga",
  "Ballito",
  "Pietermaritzburg",
  "Johannesburg",
  "Pretoria",
  "Cape Town",
  "Gqeberha",
  "Bloemfontein",
] as const;

export const CUSTOMER_INTERESTS = [
  { id: "RIDE", label: "Rides", desc: "Airport, daily commute" },
  { id: "GROCERY", label: "Food & groceries", desc: "Meals and essentials" },
  { id: "BEAUTY", label: "Beauty", desc: "Skincare & makeup" },
  { id: "LIQUOR", label: "Liquor", desc: "18+ licensed delivery" },
  { id: "FASHION", label: "Fashion", desc: "Apparel & sneakers" },
  { id: "PHARMACY", label: "Pharma", desc: "Scripts & wellness" },
  { id: "DELIVERY", label: "Parcels", desc: "Send anything" },
] as const;

export const DRIVER_VEHICLE_TYPES = [
  { id: "go", label: "nowww Go", desc: "Sedan / hatch · everyday rides", seats: 4 },
  { id: "comfort", label: "nowww Comfort", desc: "Newer cars · extra space", seats: 4 },
  { id: "xl", label: "nowww XL", desc: "SUV / van · up to 6", seats: 6 },
  { id: "black", label: "nowww Black", desc: "Premium black cars", seats: 4 },
  { id: "moto", label: "nowww Moto", desc: "Bike · solo trips", seats: 1 },
] as const;

export const MERCHANT_VERTICALS = [
  { id: "GROCERY", label: "Food & groceries" },
  { id: "BEAUTY", label: "Beauty & wellness" },
  { id: "LIQUOR", label: "Liquor (licensed)" },
  { id: "FASHION", label: "Fashion & apparel" },
  { id: "PHARMACY", label: "Pharmacy" },
  { id: "DELIVERY", label: "General retail / parcels" },
] as const;

export const DRIVER_DOC_CHECKLIST = [
  { id: "id", label: "SA ID or passport", required: true },
  { id: "license", label: "Valid driving licence", required: true },
  { id: "registration", label: "Vehicle registration (disc)", required: true },
  { id: "photo", label: "Profile photo", required: true },
  { id: "pdp", label: "Professional Driving Permit (optional)", required: false },
  // Needed to be paid, not to be approved. A General who has passed their
  // documents can start earning while this is outstanding; they simply cannot
  // be paid out until an operator has a letter to read the account off. Marking
  // it required would block approval on a document nobody needs until the first
  // payout run.
  { id: "bank", label: "Bank confirmation letter (needed before you can be paid)", required: false },
] as const;

export const MERCHANT_DOC_CHECKLIST = [
  { id: "cipc", label: "CIPC / business registration", required: true },
  { id: "id", label: "Owner SA ID", required: true },
  { id: "bank", label: "Business bank account", required: true },
  { id: "liquor", label: "Liquor licence (if selling alcohol)", required: false },
] as const;

/**
 * What a customer uploads so an operator can confirm who they are before they
 * may request Control Room help (docs/CONTROL_ROOM.md). The selfie holding the
 * document is what ties the ID to the person holding the phone.
 */
export const CUSTOMER_ID_CHECKLIST = [
  { id: "id", label: "SA ID or passport", required: true },
  { id: "selfie", label: "A selfie holding the same ID", required: true },
] as const;
