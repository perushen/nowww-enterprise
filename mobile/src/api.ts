import Constants from "expo-constants";
import { publicFetch, request } from "./request";
import { Platform } from "react-native";
import { detectSafety, safetyResponse, type SafetyResponse } from "./safety-check";

/**
 * Android emulator reaches host via 10.0.2.2; iOS simulator via localhost.
 * Physical devices: set EXPO_PUBLIC_API_URL to your LAN IP (e.g. http://192.168.x.x:3000).
 */
function resolveApiBase() {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, "");
  }
  const extra = Constants.expoConfig?.extra?.apiUrl as string | undefined;
  if (extra && !extra.includes("localhost")) return extra.replace(/\/$/, "");
  if (Platform.OS === "android") return "http://10.0.2.2:3000";
  return "http://localhost:3000";
}

export const API_BASE = resolveApiBase();

/**
 * Anything below that belongs to a person goes through `request`, which
 * attaches the session token. These calls used to use `fetch` directly and
 * sent nothing, so every one of them reached the server anonymously -- the
 * orders list, the booking detail, checkout. The driver half of this app had
 * been doing it properly all along.
 */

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
  token: string;
  totalCents: number;
  distanceKm: number;
  durationMin: number;
};

export async function quoteRide(input: {
  pickup: { address: string; lat: number; lng: number };
  dropoff: { address: string; lat: number; lng: number };
  productId?: string;
}): Promise<RideQuote> {
  const data = await request<{
    token: string;
    quote: { totalCents: number; route: { distanceKm: number; durationMin: number } };
  }>("/api/transport/quote", {
    method: "POST",
    body: JSON.stringify({
      service: "RIDE",
      productId: input.productId ?? "go",
      pickup: input.pickup,
      dropoff: input.dropoff,
    }),
  });
  return {
    token: data.token,
    totalCents: data.quote.totalCents,
    distanceKm: data.quote.route.distanceKm,
    durationMin: data.quote.route.durationMin,
  };
}

/** Confirm exactly the quote that was shown. The price rides in the token. */
export async function confirmRide(token: string) {
  return request<{ bookingId: string; paymentStatus: string }>("/api/transport/confirm", {
    method: "POST",
    body: JSON.stringify({ token, confirmed: true }),
  });
}

export async function listBookings() {
  const data = await request<{ bookings: unknown }>("/api/bookings");
  return data.bookings as Array<{
    id: string;
    type: string;
    status: string;
    total: number;
    paymentStatus?: string;
    createdAt: string;
    pickup?: { address?: string };
    dropoff?: { address?: string };
  }>;
}

export async function getBooking(id: string) {
  const data = await request<{ booking: unknown }>(`/api/bookings/${encodeURIComponent(id)}`);
  return data.booking;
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
  mode: "paystack" | "stripe" | "demo" | "proposal" | string;
  url?: string;
  reference?: string;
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

export async function documentChecklist() {
  return request<{
    checklist: DocumentChecklistItem[];
    outstanding: string[];
    accept: string[];
    maxBytes: number;
    bucket: string;
  }>("/api/onboarding/documents");
}

export async function documentTarget(input: {
  kind: string;
  contentType: string;
  sizeBytes: number;
}) {
  return request<{ bucket: string; storagePath: string; maxBytes: number }>(
    "/api/onboarding/documents/target",
    { method: "POST", body: JSON.stringify(input) },
  );
}

export async function reportDocument(input: {
  kind: string;
  contentType: string;
  sizeBytes: number;
  storagePath: string;
  originalName: string;
}) {
  return request<{ document: { id: string; kind: string } }>("/api/onboarding/documents", {
    method: "POST",
    body: JSON.stringify(input),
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
  dropoff?: { address?: string } | null;
};

export async function merchantDashboard() {
  return request<{
    vendor: { id: string; businessName: string; approvalStatus: string };
    recentDemand: MerchantOrder[];
    metrics: { productCount: number; weekDemand: number; weekGmvPaid: number };
  }>("/api/vendors/me");
}

/** Move an order to preparing, or to ready. The server enforces the order. */
export async function acknowledgeOrder(bookingId: string, action: "prepare" | "ready") {
  return request<{ ok: boolean }>("/api/vendors/orders/ack", {
    method: "POST",
    body: JSON.stringify({ bookingId, action }),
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

export type NoahProposal = {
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
 * the server keeps the last six and ignores anything else (app/api/agent/order).
 */
export async function askNoah(message: string, history: string[] = []): Promise<NoahProposal> {
  const danger = detectSafety(message);
  if (danger) {
    const safety = safetyResponse(danger);
    return { reply: safety.reply, products: [], mode: "safety", safety };
  }
  const res = await publicFetch("/api/agent/order", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history: history.map((content) => ({ role: "user", content })) }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || "Noah could not answer that");
  return data as NoahProposal;
}

export type BasketQuote = {
  token: string;
  totalCents: number;
  merchant: string;
  items: Array<{ name: string; quantity: number; unitCents: number }>;
};

export async function quoteBasket(input: {
  items: NoahPick[];
  fulfillment: "delivery" | "collection";
  destination?: { address: string; lat: number; lng: number };
}) {
  const data = await request<{
    token: string;
    quote: { totalCents: number; merchant: string; items: BasketQuote["items"] };
  }>("/api/agent/quote", { method: "POST", body: JSON.stringify(input) });
  return { token: data.token, ...data.quote } as BasketQuote;
}

/** Confirm exactly the basket that was priced. */
export async function confirmBasket(token: string) {
  return request<{ bookingId: string; paymentStatus: string }>("/api/agent/confirm", {
    method: "POST",
    body: JSON.stringify({ token, confirmed: true }),
  });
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
