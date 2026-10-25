import { ApiError, publicFetch, request } from "./request";
import { accessToken } from "./session";
import { awaitWithSignal, requestSignal, throwIfCancelled } from "./request-signal";
import { noahDialogue, type NoahDialogueTurn, NOAH_HISTORY_LIMIT } from "../../lib/noah-context";
import { redactNoahPrompt } from "../../lib/noah/privacy";
import { detectSafety, safetyResponse, type SafetyResponse } from "./safety-check";

export { API_BASE } from "./api-base";

/**
 * Anything below that belongs to a person goes through `request`, which
 * attaches the session token. These calls used to use `fetch` directly and
 * sent nothing, so every one of them reached the server anonymously -- the
 * orders list, the booking detail, checkout. The driver half of this app had
 * been doing it properly all along.
 */

/** Authenticated, server-side address search needs no device GPS permission. */
export type RidePlace = { id: string; address: string; lat: number; lng: number };

export async function searchRidePlaces(query: string, signal?: AbortSignal): Promise<RidePlace[]> {
  const typed = query.trim();
  if (typed.length < 3 || typed.length > 200) throw new Error("Enter an address or landmark (3–200 characters).");
  const data = await request<{ places: RidePlace[] }>(
    `/api/ride/places?query=${encodeURIComponent(typed)}`,
    { signal, cache: "no-store" },
  );
  if (!Array.isArray(data.places)) throw new Error("Address search returned an invalid response.");
  return data.places.filter((place) =>
    typeof place.id === "string" && typeof place.address === "string" &&
    Number.isFinite(place.lat) && Math.abs(place.lat) <= 90 &&
    Number.isFinite(place.lng) && Math.abs(place.lng) <= 180
  );
}

/**
 * A ride is priced by the server, from a real route.
 *
 * The ride screen used to decide the fare itself -- `const estimate = 89`, the
 * same number for every trip -- and post it. A price the platform did not
 * calculate is a price it cannot honour, so it quotes, shows what it actually
 * costs, and confirms what the customer saw. The price travels in the token,
 * which is why it cannot be edited between the two calls.
 */
export type RideQuote = {
  /** Opaque server reference used to recover this exact confirmation. */
  id: string;
  token: string;
  totalCents: number;
  distanceKm: number;
  durationMin: number;
  productId: string;
  availableDrivers: number;
  expiresAt: number;
  options: Array<{ productId: string; totalCents: number }>;
};

export async function quoteRide(input: {
  pickup: { address: string; lat: number; lng: number };
  dropoff: { address: string; lat: number; lng: number };
  productId?: string;
}, signal?: AbortSignal): Promise<RideQuote> {
  const data = await request<{
    token: string;
    quote: { id: string; totalCents: number; productId: string; availableDrivers: number; expiresAt: number; route: { distanceKm: number; durationMin: number } };
    options?: Array<{ productId: string; totalCents: number }>;
  }>("/api/transport/quote", {
    method: "POST",
    signal,
    body: JSON.stringify({
      service: "RIDE",
      productId: input.productId ?? "go",
      pickup: input.pickup,
      dropoff: input.dropoff,
    }),
  });
  return {
    id: data.quote.id,
    token: data.token,
    totalCents: data.quote.totalCents,
    distanceKm: data.quote.route.distanceKm,
    durationMin: data.quote.route.durationMin,
    productId: data.quote.productId,
    availableDrivers: data.quote.availableDrivers,
    expiresAt: data.quote.expiresAt,
    options: data.options ?? [],
  };
}

/** Confirm exactly the quote that was shown. The price rides in the token. */
export async function confirmRide(token: string, signal?: AbortSignal) {
  return request<{ bookingId: string; paymentStatus: string }>("/api/transport/confirm", {
    method: "POST",
    body: JSON.stringify({ token, confirmed: true }),
    signal,
  });
}

/** Read only the authenticated owner's original ride. A 404 does not prove
 * that a confirmation still running on the server will never commit. */
export async function readRideConfirmation(quoteId: string, signal?: AbortSignal) {
  if (!/^[a-z0-9-]{1,100}$/i.test(quoteId)) throw new Error("The original ride reference is unavailable. Check your orders.");
  const id = `trip_${quoteId}`;
  try {
    const data = await request<{ booking: { id: string; type: string; status: string; paymentStatus?: string } }>(`/api/bookings/${encodeURIComponent(id)}`, { signal });
    if (data?.booking?.id !== id || data.booking.type !== "RIDE" || !["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED", "COMPLETED", "CANCELLED"].includes(data.booking.status)) throw new Error("The original ride status could not be verified.");
    return data.booking;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export type RideRecoveryReview =
  | { quoteId: string; state: "NOT_REQUESTED" | "PENDING_REVIEW"; checkedAt: string; requestId?: string }
  | { quoteId: string; state: "BOOKED"; checkedAt: string; booking: { id: string; type: "RIDE"; status: string; paymentStatus: string } }
  | { quoteId: string; state: "DEFINITIVELY_NOT_CREATED"; checkedAt: string; requestId: string; resolutionId: string; resolvedAt: string };

function rideRecoveryResult(raw: unknown, quoteId: string): RideRecoveryReview {
  const unavailable = () => { throw new Error("The original ride review could not be verified. Check again before starting another request."); };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return unavailable();
  const result = raw as Record<string, unknown>;
  const reference = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9_-]{1,200}$/i.test(value);
  const date = (value: unknown): value is string => typeof value === "string" && value.length <= 40 && Number.isFinite(Date.parse(value));
  if (result.quoteId !== quoteId || !date(result.checkedAt)) return unavailable();
  if (result.state === "DEFINITIVELY_NOT_CREATED") {
    if (!reference(result.requestId) || !reference(result.resolutionId) || !date(result.resolvedAt)) return unavailable();
    return { quoteId, state: result.state, checkedAt: result.checkedAt, requestId: result.requestId, resolutionId: result.resolutionId, resolvedAt: result.resolvedAt };
  }
  if (result.state === "BOOKED") {
    const booking = result.booking as Record<string, unknown> | undefined;
    if (!booking || typeof booking !== "object" || Array.isArray(booking) || booking.id !== `trip_${quoteId}` || booking.type !== "RIDE" || typeof booking.status !== "string" || !["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED", "COMPLETED", "CANCELLED"].includes(booking.status) || typeof booking.paymentStatus !== "string" || !["UNPAID", "PENDING", "FAILED", "PAID", "REFUNDED"].includes(booking.paymentStatus)) return unavailable();
    return { quoteId, state: result.state, checkedAt: result.checkedAt, booking: { id: booking.id as string, type: "RIDE", status: booking.status, paymentStatus: booking.paymentStatus } };
  }
  if (result.state !== "NOT_REQUESTED" && result.state !== "PENDING_REVIEW" || result.requestId !== undefined && !reference(result.requestId)) return unavailable();
  if (result.state === "PENDING_REVIEW" && !reference(result.requestId)) return unavailable();
  return { quoteId, state: result.state, checkedAt: result.checkedAt, ...(typeof result.requestId === "string" ? { requestId: result.requestId } : {}) };
}

/** The owner-scoped recovery endpoint checks the real booking or a durable
 * operator fence. A 404, rejection or pending review never releases a marker. */
export async function readRideRecoveryReview(quoteId: string, signal?: AbortSignal) {
  if (!/^[a-z0-9-]{1,100}$/i.test(quoteId)) throw new Error("The original ride reference is unavailable. Check your orders.");
  return rideRecoveryResult(await request<unknown>(`/api/transport/recovery?quoteId=${encodeURIComponent(quoteId)}`, { signal, cache: "no-store" }), quoteId);
}

/** Explicitly request human review; this neither cancels nor creates a ride. */
export async function requestRideRecoveryReview(quoteId: string, signal?: AbortSignal) {
  if (!/^[a-z0-9-]{1,100}$/i.test(quoteId)) throw new Error("The original ride reference is unavailable. Check your orders.");
  return rideRecoveryResult(await request<unknown>("/api/transport/recovery", { method: "POST", body: JSON.stringify({ quoteId }), signal }), quoteId);
}

/**
 * A customer's order, as /api/bookings and /api/bookings/[id] send it to the
 * person who placed it. Only the fields the app reads are named.
 *
 * `fulfillment` is the booking's own column: "collection" means there is no
 * General, and the store's acknowledgement moves the order to IN_PROGRESS and
 * then ARRIVED (ready to collect). `merchantOverdue` is worked out by the
 * server, from the same window its follow-up uses, and only the detail route
 * sends it.
 */
export type CustomerBooking = {
  id: string;
  type: string;
  status: string;
  total: number;
  /** Authoritative server amounts; older responses may omit these fields. */
  totalCents?: number | null;
  creditAppliedCents?: number;
  currency?: string;
  paymentProvider?: string | null;
  paymentStatus?: string;
  merchantStatus?: string | null;
  fulfillment?: string | null;
  createdAt: string;
  vendorId?: string | null;
  vendor?: { businessName?: string } | null;
  /** The store's address line, for a customer collecting (detail route only). */
  storeAddress?: string | null;
  pickup?: { address?: string; lat?: number; lng?: number } | null;
  dropoff?: { address?: string; lat?: number; lng?: number } | null;
  otpCode?: string | null;
  otpVerified?: boolean | null;
  pickupCode?: string | null;
  merchantOverdue?: boolean;
  driver?: { vehicle?: string; user?: { name?: string } | null } | null;
};

export async function listBookings() {
  const data = await request<{ bookings: CustomerBooking[] }>("/api/bookings?take=40");
  return data.bookings ?? [];
}

export async function getBooking(id: string, signal?: AbortSignal) {
  const data = await request<{ booking: CustomerBooking }>(`/api/bookings/${encodeURIComponent(id)}`, { signal });
  return data.booking;
}

/**
 * Cancel an order. The server accepts this only while it is PENDING or
 * ASSIGNED, and on a paid order asks the provider for a refund. `message` is
 * set when the order is cancelled but the refund request could not be
 * confirmed: it is still cancelled, and the customer is told it is being
 * followed up rather than shown an error that reads as "not cancelled".
 */
export async function cancelBooking(id: string, signal?: AbortSignal) {
  return request<{ booking: Partial<CustomerBooking> | null; message?: string }>(
    `/api/bookings/${encodeURIComponent(id)}/cancel`,
    { method: "POST", signal },
  );
}

/**
 * A new handover code. "delivery" is the customer's code for their General;
 * "pickup" is the store's code for the General collecting a ready delivery.
 * The server allows one a minute, and only while the order is paid and open.
 */
export async function renewCode(bookingId: string, stage: "delivery" | "pickup", signal?: AbortSignal) {
  return request<{ ok: true; otpCode?: string; pickupCode?: string }>(
    `/api/bookings/${encodeURIComponent(bookingId)}/otp`,
    { method: "POST", body: JSON.stringify({ action: "resend", stage }), signal },
  );
}

/** Legacy acknowledgement only: the store must verify the customer handover
 * code to complete collection. This succeeds only for an already verified,
 * completed order; it cannot let the customer complete their own collection. */
export async function confirmCollected(bookingId: string, signal?: AbortSignal) {
  return request<{ ok: true }>("/api/agent/collected", {
    method: "POST",
    body: JSON.stringify({ bookingId, confirmed: true }),
    signal,
  });
}

/**
 * Ask the payment provider, through NOWWW, how an attempt went.
 *
 * The order alone can say PENDING for a while after a declined card, because
 * Paystack's "failed" reaches it only through this check or the webhook. Both
 * routes verify with the provider and settle idempotently, so asking again is
 * always safe and never charges anything.
 */
export async function verifyPayment(opened: CheckoutOpened) {
  const path = opened.mode === "paystack" && opened.reference
    ? `/api/checkout/paystack/confirm?reference=${encodeURIComponent(opened.reference)}`
    : opened.mode === "stripe" && opened.sessionId
      ? `/api/checkout/confirm?session_id=${encodeURIComponent(opened.sessionId)}`
      : null;
  if (!path) return null;
  const data = await request<{ paymentStatus?: string }>(path);
  return data.paymentStatus === "paid" ? "paid" : data.paymentStatus === "failed" ? "failed" : "pending";
}

/**
 * Open a payment for an order.
 *
 * Reaching the server anonymously was the worst of the unauthenticated calls,
 * because the server scopes the booking to the caller -- an unauthenticated
 * checkout is one that cannot prove the order is yours.
 *
 * `url` is the provider's hosted page. The amount is never sent from here: the
 * server prices the booking it already holds, so nothing this app says can
 * change what is charged.
 */
export type CheckoutOpened = {
  mode: "paystack" | "stripe" | "demo" | string;
  url?: string;
  /** Paystack's reference for this order's attempt; a retry reuses it. */
  reference?: string;
  /** Stripe's checkout session. */
  sessionId?: string;
  testMode?: boolean;
  notice?: string;
};

export async function checkout(bookingId: string) {
  return request<CheckoutOpened>("/api/checkout", {
    method: "POST",
    body: JSON.stringify({ bookingId }),
  });
}

export async function health() {
  const res = await publicFetch("/api/health");
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Health failed");
  return data;
}

/**
 * Real merchants, with real products, at real prices.
 *
 * The feed used to ship four invented shops -- FreshMart, Farm Gate, Snack Hub,
 * Cellar Door -- with prices this app made up and a R35 delivery fee it also
 * made up, all of it presented as orderable. None of those businesses exist.
 *
 * `located` says whether the list was filtered to what can actually reach the
 * shopper, and `priceConfirmed` says whether a merchant has agreed to supply at
 * that price. Both are passed through rather than flattened away, because a
 * shopper needs to see an unconfirmed price as unconfirmed.
 */
export type CatalogueProduct = {
  id: string;
  name: string;
  price: number;
  category: string;
  priceConfirmed?: boolean;
  description?: string | null;
  imageUrl?: string | null;
};

export type CatalogueMerchant = {
  id: string;
  businessName: string;
  proposalOnly?: boolean;
  distanceKm?: number | null;
  products: CatalogueProduct[];
};

export async function catalogue(input?: { lat?: number; lng?: number; service?: string }) {
  const params = new URLSearchParams();
  if (input?.service) params.set("service", input.service);
  if (typeof input?.lat === "number" && typeof input?.lng === "number") {
    params.set("lat", String(input.lat));
    params.set("lng", String(input.lng));
  }
  const query = params.toString();
  const res = await publicFetch(`/api/vendors/catalog${query ? `?${query}` : ""}`);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || "Could not load shops");
  return data as {
    located: boolean;
    count: number;
    coverageNotice: string;
    merchants: CatalogueMerchant[];
  };
}

/**
 * Submitting an identity document.
 *
 * Three steps, and the middle one does not go through this server at all:
 *
 *   1. ask for a path        the server derives it from the caller's own id
 *   2. upload the bytes      straight to storage, as the signed-in person
 *   3. report it             the server checks the object is really there
 *
 * The upload is direct because the bucket's own policies are the enforcement:
 * a path begins with the uploader's auth id, and the policy refuses anything
 * that does not. Routing bytes through the API would put this platform between
 * a person and their own folder and prove nothing extra.
 *
 * The path is never composed here. A client that invents its own path is a
 * client that can try to write into somebody else's, and being refused by a
 * policy is a worse way to find that out than never being able to ask.
 */
export type DocumentChecklistItem = {
  id: string;
  label: string;
  required: boolean;
  uploaded: boolean;
  uploadedAt: string | null;
  originalName: string | null;
};

export async function documentChecklist(signal?: AbortSignal) {
  return request<{
    checklist: DocumentChecklistItem[];
    outstanding: string[];
    accept: string[];
    maxBytes: number;
    bucket: string;
  }>("/api/onboarding/documents", { signal });
}

export async function documentTarget(input: {
  kind: string;
  contentType: string;
  sizeBytes: number;
}, signal?: AbortSignal) {
  return request<{ bucket: string; storagePath: string; maxBytes: number }>(
    "/api/onboarding/documents/target",
    { method: "POST", body: JSON.stringify(input), signal },
  );
}

export async function reportDocument(input: {
  kind: string;
  contentType: string;
  sizeBytes: number;
  storagePath: string;
  originalName: string;
}, signal?: AbortSignal) {
  return request<{ document: { id: string; kind: string } }>("/api/onboarding/documents", {
    method: "POST",
    body: JSON.stringify(input),
    signal,
  });
}

/**
 * Creating an account.
 *
 * Every rule about what is acceptable lives on the server, and its message is
 * what gets shown. This sends what was typed, tidied into the shape the server
 * reads, and never decides for itself that something is invalid -- a client
 * rule that disagrees with the server either blocks a number it would accept
 * or promises one it will refuse.
 *
 * Unauthenticated by definition, so this one does not go through `request`.
 */
export async function registerAccount(input: {
  name: string;
  email: string;
  phone: string;
  city: string;
  password: string;
  role: "USER" | "DRIVER" | "VENDOR";
  businessName?: string;
  vehicle?: string;
  rideProduct?: string;
}) {
  const res = await publicFetch("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || "That account could not be created");
  return data as { user?: { id: string; role: string }; next?: string };
}

/**
 * A merchant's own shop: what has been ordered, and moving an order along.
 *
 * The same two endpoints the web merchant console uses. A VENDOR could
 * register from this app and then had nowhere to go, which made the role a
 * dead end -- the app offered to make somebody a merchant and then could not
 * show them a single order.
 */
export type MerchantOrder = {
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus: string;
  merchantStatus: string;
  fulfillment: string;
  createdAt: string;
  /** Shown to the store once a delivery is ready, for the General's pickup. */
  pickupCode?: string | null;
  /**
   * What was ordered, and nothing else: the server stopped sending the route
   * to the customer's door and the payment session, and the drop-off address
   * with them. Where the customer lives is the General's to know.
   */
  aiAgentLog?: { fulfillment?: string; items?: Array<{ name: string; quantity: number }> } | null;
};

export type MerchantProduct = {
  id: string;
  name: string;
  price: number;
  available: boolean;
  /** False for an indicative price nobody at the store has confirmed. */
  priceConfirmed?: boolean;
};

export type MerchantVendor = {
  id: string;
  businessName: string;
  approvalStatus: string;
  approvalNote?: string | null;
  /** A pilot proposal: listed, and not taking orders until an operator switches it live. */
  proposalOnly?: boolean;
  products?: MerchantProduct[];
};

export async function merchantDashboard(signal?: AbortSignal) {
  return request<{
    vendor: MerchantVendor;
    recentDemand: MerchantOrder[];
    metrics: { productCount: number; weekDemand: number; weekGmvPaid: number };
  }>("/api/vendors/me", { signal });
}

/** The owner confirms the prices they have checked; those products are shown again. */
export async function confirmPrices(ids: string[], signal?: AbortSignal) {
  return request<{ confirmed: number }>("/api/vendors/products/confirm", {
    method: "POST",
    body: JSON.stringify({ ids }),
    signal,
  });
}

export type MerchantPayouts = {
  balance: { owedCents: number; unsettledCents: number; inFlightCents: number; readyCents: number; paidCents: number; currency: string };
  recent: Array<{ amountCents: number; currency: string; status: "PENDING" | "RECORDED" | "REVERSED"; paidAt: string; reference: string }>;
};

/** What NOWWW owes this store and has paid it, from the ledger. Read-only. */
export async function merchantPayouts(signal?: AbortSignal) {
  return request<MerchantPayouts>("/api/vendors/payouts", { signal });
}

/** Move an order to preparing, or to ready. The server enforces the order. */
export async function acknowledgeOrder(bookingId: string, action: "prepare" | "ready", signal?: AbortSignal) {
  return request<{ ok: boolean }>("/api/vendors/orders/ack", {
    method: "POST",
    body: JSON.stringify({ bookingId, action }),
    signal,
  });
}

/**
 * Noah, doing what Noah does on the platform.
 *
 * This app used to call /api/ai/recommend and render the prose it returned.
 * That is a conversation, not an agent: somebody asked for help planning
 * dinner, got a nicely written paragraph, and then had to go and find the
 * items themselves. The platform's Noah proposes from the real catalogue,
 * prices it, and can place the order.
 *
 * Three steps, and the middle one is why the first cannot charge anybody:
 *
 *   ask      Noah proposes real products, by id, from the real catalogue
 *   quote    the server prices those ids and signs the result
 *   confirm  the signed quote becomes an order
 *
 * A proposal is never a booking. The price is set when the server quotes it,
 * and it travels in a token, so nothing between the proposal and the
 * confirmation can change what is charged -- including Noah.
 */
/** Read-only transport fields rendered here. Server-owned state is never sent as authority. */
export type NoahTaskState = {
  version: 1;
  status: "waiting_input" | "researching" | "preparing" | "awaiting_review" | "submitting" | "confirmed" | "partially_completed" | "failed" | "cancelled";
  summary: string;
  unresolvedInputs: Array<{ key: string; prompt: string }>;
  draftActions: Array<{ id: string; kind: "cart" | "ride" | "parcel" | "handoff"; title: string; reviewRequired: true; status: "needs_review" | "blocked" }>;
};
export type NoahResearchSource = { title: string; url: string; retrievedAt: string; asOf: string | null; uncertainty: string[] };
export type NoahResearchCard = {
  id: string; kind: "branch" | "public_research"; title: string; branch?: string; area?: string; text: string;
  openingHours?: { status: "open" | "closed" | "unknown"; reason: string; timeZone: "Africa/Johannesburg"; hours?: Array<{ open: string; close: string }>; uncertainty: string[] };
  orderEligibility: { status: "requires_review" | "unavailable" | "unknown"; reason: string };
  sourceUrl: string | null; retrievedAt: string | null; asOf: string | null; uncertainty: string[];
  nextAction: { label: string; url?: string };
};
export type NoahResearchResult = {
  status: "needs_location" | "complete" | "partial" | "unavailable" | "cancelled";
  kind: "open_now" | "weather" | "local" | "current" | "web";
  searchSuggestionsHtml?: string; reply: string; question?: string;
  cards: NoahResearchCard[]; sources: NoahResearchSource[]; providerState: string; checked: boolean;
};

export type NoahPick = { productId: string; quantity: number };

export type NoahProduct = {
  id: string;
  name: string;
  priceCents: number;
  merchant?: string;
  /** A pilot proposal store: shown, never ordered from (src/pilot-proposal.ts). */
  proposalOnly?: boolean;
  /** False for an indicative price the store has not confirmed. */
  priceConfirmed?: boolean;
};

export type NoahRecipe = {
  title: string; servings: number;
  ingredients: Array<{ name: string; amount: number | null; unit: string }>;
  steps: string[]; missingIngredients: string[];
};
export type NoahProposal = {
  recipe?: NoahRecipe;
  taskState?: NoahTaskState;
  research?: NoahResearchResult;
  reply: string;
  /**
   * Products Noah found, priced in cents from the store's own rows. This was
   * typed as `price` in rand, which the server never sent, so the first
   * answer that listed products crashed the screen showing it.
   */
  products: NoahProduct[];
  picks?: NoahPick[];
  needsClarification?: boolean;
  catalogueAvailable?: boolean;
  mode?: string;
  safety?: SafetyResponse;
  /** Noah's general knowledge, shown apart and labelled: not a NOWWW listing. */
  knowledge?: string;
  knowledgeNote?: string;
  /** A meal or shopping-list plan: the server's MealPlan (lib/meal-plans.ts). */
  plan?: NoahPlan;
  /** Services Noah suggests, such as a ride with the place it resolved (lib/noah-links.ts). */
  actions?: NoahAction[];
};

export type NoahAction = {
  type: string;
  title: string;
  notes?: string;
  pickupQuery?: string;
  destinationQuery?: string;
};

/**
 * The fields of the server's MealPlan this app reads. Declared here because
 * the app cannot import from outside mobile/; the server adds fields freely,
 * and anything missing (a plan from an older server) is treated as empty.
 */
export type NoahPlan = {
  kind?: "meal" | "list";
  title: string;
  people: number;
  stores: Array<{
    vendorId: string;
    merchant: string;
    proposalOnly: boolean;
    items: Array<{ productId: string; name: string; quantity: number; unitCents: number; for: string; need: string; sized: boolean; halaalNamed?: boolean; indicative?: boolean }>;
    subtotalCents: number;
  }>;
  missing: Array<{ item: string; need: string; optional: boolean; reason: string }>;
  notes: string[];
  recipes?: Array<{ id: string; title: string; serves: number; prepMinutes: number; cookMinutes: number; steps: string[] }>;
};

/**
 * Anonymous by design: browsing and asking do not need an account.
 *
 * Somebody in danger is answered here, before any request, with the same
 * answer the server would give -- the server's check only answers, it records
 * nothing -- so the emergency numbers need no signal and the words never leave
 * the phone.
 */
/**
 * `history` is what the customer said earlier in this conversation, oldest
 * first, so "and for 8 people" means something. Only their own words are sent;
 * the shared bounded history contract also applies on the server.
 */
export async function askNoah(message: string, history: string[] = [], signal?: AbortSignal, conversation: NoahDialogueTurn[] = []): Promise<NoahProposal> {
  message = redactNoahPrompt(message);
  history = history.map(redactNoahPrompt);
  throwIfCancelled(signal);
  const danger = detectSafety(message);
  if (danger) {
    const safety = safetyResponse(danger);
    return { reply: safety.reply, products: [], mode: "safety", safety };
  }
  const deadline = requestSignal(signal);
  try {
    const token = await awaitWithSignal(accessToken(), deadline.signal);
    throwIfCancelled(deadline.signal);
    const payload = { message, conversation: noahDialogue(conversation), history: history.slice(-NOAH_HISTORY_LIMIT).map((content) => ({ role: "user", content: content.slice(0, 2000) })) };
    const encoder = new TextEncoder();
    const oversized = () => encoder.encode(JSON.stringify(payload)).byteLength > 60_000;
    while (payload.conversation.length > 2 && oversized()) payload.conversation.shift();
    while (payload.history.length && oversized()) payload.history.shift();
    while (payload.conversation.length && oversized()) payload.conversation.shift();
    const res = await publicFetch("/api/agent/order", {
      signal: deadline.signal,
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    throwIfCancelled(deadline.signal);
    if (!res.ok) throw new Error(data?.error || "Noah could not answer that");
    return privateNoahProposal(data as NoahProposal);
  } catch (error) {
    throwIfCancelled(signal);
    if (deadline.signal.aborted) throw new Error("Noah's response timed out. Try again when your connection is ready.");
    throw error;
  } finally { deadline.dispose(); }
}

/** Redact conversational fields; catalogue IDs, picks and signed quote tokens stay intact. */
function privateNoahProposal(proposal: NoahProposal): NoahProposal {
  const r = redactNoahPrompt;
  return { ...proposal,
    recipe: proposal.recipe ? { ...proposal.recipe, title: r(proposal.recipe.title), ingredients: proposal.recipe.ingredients.map(item => ({ ...item, name: r(item.name), unit: r(item.unit) })), steps: proposal.recipe.steps.map(r), missingIngredients: proposal.recipe.missingIngredients.map(r) } : undefined,
    reply: r(proposal.reply), knowledge: proposal.knowledge ? r(proposal.knowledge) : undefined,
    taskState: proposal.taskState ? { ...proposal.taskState, summary: r(proposal.taskState.summary), unresolvedInputs: proposal.taskState.unresolvedInputs.map(item => ({ ...item, prompt: r(item.prompt) })), draftActions: proposal.taskState.draftActions.map(action => ({ ...action, title: r(action.title) })) } : undefined,
    research: proposal.research ? { ...proposal.research, reply: r(proposal.research.reply), question: proposal.research.question ? r(proposal.research.question) : undefined, cards: proposal.research.cards.map(card => ({ ...card, title: r(card.title), text: r(card.text), branch: card.branch ? r(card.branch) : undefined, area: card.area ? r(card.area) : undefined, uncertainty: card.uncertainty.map(r), orderEligibility: { ...card.orderEligibility, reason: r(card.orderEligibility.reason) } })), sources: proposal.research.sources.map(source => ({ ...source, title: r(source.title), uncertainty: source.uncertainty.map(r) })) } : undefined,
    plan: proposal.plan ? { ...proposal.plan, title: r(proposal.plan.title), notes: proposal.plan.notes.map(r), missing: proposal.plan.missing.map(item => ({ ...item, item: r(item.item), need: r(item.need), reason: r(item.reason) })), recipes: proposal.plan.recipes?.map(recipe => ({ ...recipe, title: r(recipe.title), steps: recipe.steps.map(r) })) } : undefined,
    actions: proposal.actions?.map(action => ({ ...action, title: r(action.title), notes: action.notes ? r(action.notes) : undefined, pickupQuery: action.pickupQuery ? r(action.pickupQuery) : undefined, destinationQuery: action.destinationQuery ? r(action.destinationQuery) : undefined })),
  };
}

export type BasketQuote = {
  token: string;
  id?: string;
  expiresAt?: number;
  fulfillment?: "collection" | "delivery";
  deliveryCents?: number;
  totalCents: number;
  merchant: string;
  items: Array<{ name: string; quantity: number; unitCents: number }>;
  /**
   * The facts confirmation acts on, carried on the server's quote. Either one
   * means /api/agent/confirm will refuse the order, so the app says so beside
   * the price instead of offering a button that can only fail.
   */
  proposalOnly?: boolean;
  indicativePricing?: boolean;
};

export async function quoteBasket(input: {
  items: NoahPick[];
  fulfillment: "delivery" | "collection";
  destination?: { address: string; lat: number; lng: number };
}, signal?: AbortSignal) {
  const data = await request<{
    token: string;
    quote: Omit<BasketQuote, "token">;
  }>("/api/agent/quote", { method: "POST", body: JSON.stringify(input), signal });
  return { token: data.token, ...data.quote } as BasketQuote;
}

/** Confirm exactly the basket that was priced. */
export async function confirmBasket(token: string, signal?: AbortSignal) {
  return request<{ bookingId: string; paymentStatus: string }>("/api/agent/confirm", {
    method: "POST",
    signal,
    body: JSON.stringify({ token, confirmed: true }),
  });
}

/** A read of the exact original request. A 404 is not proof an in-flight write failed. */
export async function readBasketConfirmation(quoteId: string, signal?: AbortSignal) {
  if (!/^[a-z0-9-]{1,100}$/i.test(quoteId)) throw new Error("The original order reference is unavailable. Check your orders.");
  const id = `noah_${quoteId}`;
  try {
    const data = await request<{ booking: { id: string; status: string; paymentStatus?: string } }>(`/api/bookings/${encodeURIComponent(id)}`, { signal });
    if (data?.booking?.id !== id || !["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED", "COMPLETED", "CANCELLED"].includes(data.booking.status)) throw new Error("The original order status could not be verified.");
    return data.booking;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** One of the signed-in person's own notifications (/api/notifications). */
export type InboxNotification = {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
  data?: unknown;
};

export async function notifications(take = 30, signal?: AbortSignal) {
  return request<{ notifications: InboxNotification[]; unreadCount: number }>(`/api/notifications?take=${take}`, { signal });
}

export async function markNotificationRead(id: string) {
  return request<unknown>("/api/notifications", { method: "PATCH", body: JSON.stringify({ id }) });
}

/** Who is signed in, as the server knows them: the role decides where an alert leads. */
export async function whoAmI() {
  return request<{ user: { id: string; name?: string | null; email?: string | null; role: string } }>("/api/me");
}

/** Reward credit, as the platform accounts for it. */
export async function rewards() {
  return request<{
    enabled: boolean;
    balance: { availableCents: number; pendingCents: number; reservedCents: number };
    tier: { label: string; ordersInWindow: number; windowDays: number };
    referral: { code: string | null; note: string };
    terms: string[];
  }>("/api/rewards");
}

/** Your own support cases, and the categories a new one may use. */
export type SupportCase = {
  id: string;
  reference: string;
  subject: string;
  category: string;
  status: string;
  createdAt: string;
  resolution: string | null;
};

export async function supportCases() {
  return request<{
    cases: SupportCase[];
    categories: string[];
    safetyNotice: string;
  }>("/api/support");
}

export async function openSupportCase(input: {
  category: string;
  subject: string;
  body: string;
  bookingId?: string;
}) {
  return request<{ case: { reference: string } }>("/api/support", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
