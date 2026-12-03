import { haversineKm } from "@/lib/ride/geo";
import { driverEarnCents } from "@/lib/ledger";
import { handoverCodeValidity } from "@/lib/otp";
import { projectParcel } from "@/lib/parcel";

/**
 * What a General is shown about a booking, before and after taking it.
 *
 * The open-jobs feed used to send every field of every booking to every
 * online General in range: the customer's name and user id, the exact
 * drop-off address and coordinates, the route to the door, the basket, and
 * the payment provider's references. A General could stay online and collect
 * names and home addresses without accepting anything.
 *
 * Before accepting, a General needs to decide: where to collect, roughly
 * where it goes and how far, and what they earn. The exact address and the
 * customer's name and number arrive with the assignment, and nothing about
 * payment is theirs to see at any point.
 */

type Place = { address?: string; lat?: number; lng?: number; instructions?: string } | null | undefined;

function asPlace(value: unknown): Place {
  return value && typeof value === "object" ? (value as Place) : null;
}

/**
 * The area of an address, never the street: the parts of
 * "12 Smith Rd, Umkomaas, KwaZulu-Natal, 4170" that hold no number, first of
 * them, so "Umkomaas". Falls back to a plain word rather than the address.
 */
export function areaOf(address: string | undefined) {
  if (!address) return "Nearby";
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  const named = parts.filter((p) => !/\d/.test(p));
  return named[0] || "Nearby";
}

function roundedKm(a: Place, b: Place) {
  if (typeof a?.lat !== "number" || typeof a.lng !== "number" || typeof b?.lat !== "number" || typeof b.lng !== "number") return null;
  return Math.round(haversineKm({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }) * 10) / 10;
}

type FeedBooking = {
  id: string;
  type: string;
  createdAt: Date | string;
  paymentStatus: string;
  fulfillment?: string | null;
  pickup: unknown;
  dropoff: unknown;
  total: number;
  totalCents?: number | null;
  orderLines?: Array<{ lineTotalCents: number }>;
  vendor?: { businessName: string } | null;
  aiAgentLog?:unknown;
};

/** An unaccepted job, as any General in range may see it. */
export function openJobForDriver(booking: FeedBooking) {
  const pickup = asPlace(booking.pickup);
  const dropoff = asPlace(booking.dropoff);
  // A store's door is a business address and is where the General goes; a
  // ride's pickup is a person's own location, so only its area is shown.
  const fromStore = Boolean(booking.vendor);
  const log=booking.aiAgentLog&&typeof booking.aiAgentLog==="object"&&!Array.isArray(booking.aiAgentLog)?booking.aiAgentLog as Record<string,unknown>:{};
  return {
    id: booking.id,
    type: booking.type,
    createdAt: booking.createdAt,
    paymentStatus: booking.paymentStatus,
    store: booking.vendor?.businessName ?? null,
    pickup: fromStore ? { address: pickup?.address ?? null } : { address: areaOf(pickup?.address ?? undefined) },
    dropoffArea: areaOf(dropoff?.address ?? undefined),
    tripKm: roundedKm(pickup, dropoff),
    earnCents: driverEarnCents(booking),
    parcel:projectParcel(log.parcel,"feed"),
  };
}

type AssignedBooking = FeedBooking & {
  status: string;
  otpVerified?: boolean | null;
  pickupVerified?: boolean | null;
  lifecycleUpdatedAt?: Date | string | null;
  user?: { name: string; phone?: string | null } | null;
  aiAgentLog?:unknown;
  paidAt?:Date|string|null;
};

/**
 * A job this General holds: now the exact places and the customer's name and
 * number for the handover. Still nothing about payment, the basket's own
 * prices, or the customer's account.
 */
export function assignedJobForDriver(booking: AssignedBooking) {
  const pickup = asPlace(booking.pickup);
  const dropoff = asPlace(booking.dropoff);
  const log=booking.aiAgentLog&&typeof booking.aiAgentLog==="object"&&!Array.isArray(booking.aiAgentLog)?booking.aiAgentLog as Record<string,unknown>:{};
  const identity=log.vehicleIdentity&&typeof log.vehicleIdentity==="object"&&!Array.isArray(log.vehicleIdentity)?log.vehicleIdentity as Record<string,unknown>:null;
  const vehicleIdentity=identity?Object.fromEntries(["vehicle","vehicleMake","vehicleModel","vehicleColour","plate"].map(key=>[key,typeof identity[key]==="string"?identity[key]:null])):null;
  const active=["ASSIGNED","IN_PROGRESS","ARRIVED"].includes(booking.status);
  const projectedPlace=(place:Place,store=false)=>!place?null:active?{address:place.address,lat:place.lat,lng:place.lng,...(place.instructions?{instructions:place.instructions}:{})}:{address:store?place.address:areaOf(place.address)};
  return {
    id: booking.id,
    type: booking.type,
    status: booking.status,
    createdAt: booking.createdAt,
    lifecycleUpdatedAt: booking.lifecycleUpdatedAt ?? null,
    paymentStatus: booking.paymentStatus,
    fulfillment: booking.fulfillment ?? null,
    otpVerified: Boolean(booking.otpVerified),
    pickupVerified: booking.pickupVerified ?? undefined,
    store: booking.vendor?.businessName ?? null,
    pickup: projectedPlace(pickup,Boolean(booking.vendor)),
    dropoff: projectedPlace(dropoff),
    // Assignment grants access to this job, not permission to disclose the
    // customer's login/contact number. Scoped chat is the default channel.
    user: booking.user ? { name: booking.user.name, phone: null } : null,
    earnCents: driverEarnCents(booking),
    vehicleIdentity,
    parcel:active?projectParcel(log.parcel,"assigned-driver"):null,
    ...(active?{handover:{pickup:handoverCodeValidity(booking,"pickup"),delivery:handoverCodeValidity(booking,"delivery")}}:{}),
  };
}
