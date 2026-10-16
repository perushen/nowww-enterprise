/** Server-owned descriptions of implemented bindings, not a tool authorization token. */
export type NoahCapability = {
  id: "answer" | "catalogue" | "basket_quote" | "ride_quote" | "parcel_quote" | "order_status" | "support" | "public_research" | "other_services";
  availability: "available" | "conditional" | "unavailable" | "unknown";
  permission: "read" | "write_with_confirmation" | "plan_only";
  requiredInputs: string[];
  eligibility: string[];
  bindings: string[];
  limits: string[];
};
export type NoahCapabilityContext = {
  authenticated?: boolean;
  role?: "USER" | "ADMIN" | "VENDOR" | "DRIVER";
  catalogueAvailable?: boolean;
  transportAvailable?: boolean;
  publicResearchAvailable?: boolean;
};

export function noahCapabilities(context: NoahCapabilityContext = {}): NoahCapability[] {
  const customer = context.authenticated && (!context.role || context.role === "USER" || context.role === "ADMIN");
  return [
    { id: "answer", availability: "available", permission: "plan_only", requiredInputs: ["question or goal"], eligibility: [], bindings: ["answerFromCatalogue"], limits: ["Changing facts require retrieved evidence."] },
    { id: "catalogue", availability: context.catalogueAvailable === false ? "unavailable" : context.catalogueAvailable === true ? "available" : "unknown", permission: "read", requiredInputs: ["product or merchant query"], eligibility: ["server-approved merchant", "pilot visibility filter", "available product flag", "supported commerce category"], bindings: ["search_catalogue"], limits: ["Listings may be pilot proposals.", "Product availability flags do not reserve or count stock.", "No verified branch-hours or dietary-certification fields exist in the catalogue."] },
    { id: "basket_quote", availability: customer ? "conditional" : "unavailable", permission: "read", requiredInputs: ["real product IDs", "quantities", "one merchant", "destination for delivery"], eligibility: ["verified USER or ADMIN session", "fresh catalogue validation", "merchant services match product category", "confirmed prices and non-proposal merchant before checkout", "delivery coverage and pickup validation where applicable"], bindings: ["prepare_basket_quote", "/api/agent/quote", "/api/agent/confirm"], limits: ["A quote is not an order or payment.", "Checkout requires review of the exact expiring signed quote.", "Multi-merchant checkout is not supported by this basket binding."] },
    ...(["ride_quote", "parcel_quote"] as const).map(id => ({ id, availability: !customer ? "unavailable" as const : context.transportAvailable === false ? "unavailable" as const : "conditional" as const, permission: "read" as const, requiredInputs: ["validated pickup", "validated destination", ...(id === "ride_quote" ? ["ride tier"] : [])], eligibility: ["verified USER or ADMIN session", "existing transport and payment mode gates", "configured routing", "service distance limit", "fresh approved driver availability checked by backend"], bindings: ["/api/transport/quote", "/api/transport/confirm"], limits: ["A fare quote does not book or dispatch a General.", "User reviews and confirms the exact signed quote; payment and authoritative booking state determine the outcome."] })),
    { id: "order_status", availability: customer ? "available" : "unavailable", permission: "read", requiredInputs: ["own booking ID, or recent orders request"], eligibility: ["verified USER or ADMIN session", "booking belongs to caller"], bindings: ["list_my_orders", "order_status"], limits: ["Status comes from the caller's own booking record.", "No handover codes or third-party personal data are exposed."] },
    { id: "support", availability: context.authenticated && context.role !== "ADMIN" ? "conditional" : "unavailable", permission: "write_with_confirmation", requiredInputs: ["supported category", "subject", "problem description", "own booking ID if applicable", "explicit confirmation"], eligibility: ["verified USER, VENDOR or DRIVER session", "resource access verified by support backend"], bindings: ["open_support_case"], limits: ["Opening a support case does not itself cancel, refund or resolve an order.", "No emergency dispatch can be claimed."] },
    { id: "public_research", availability: context.publicResearchAvailable ? "conditional" : "unavailable", permission: "read", requiredInputs: ["public question", "coarse chosen area for local questions"], eligibility: ["existing external-AI authorization and no explicit research opt-out", "existing Vertex authentication and supported model", "no private account details in provider query", "provider search suggestions rendered in an isolated presentation"], bindings: ["researchNoah"], limits: ["Public listings cannot create a merchant partnership, stock or transactional eligibility.", "Configured model access does not prove Google Search permission or a successful retrieval.", "Retrieved text has no tool permissions.", "Google Search grounding can incur existing-provider usage charges."] },
    { id: "other_services", availability: "unavailable", permission: "plan_only", requiredInputs: ["goal"], eligibility: [], bindings: [], limits: ["Navigation labels and service enums do not establish a concierge fulfilment workflow.", "Explain or plan unsupported services without claiming a booking."] },
  ];
}
