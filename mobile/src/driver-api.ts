/**
 * The General's half of the API.
 *
 * The shared authenticated caller now lives in ./request, so this file is the
 * driver's calls and nothing else. Re-exported because screens already import
 * both from here.
 */
export { ApiError, request } from "./request";
import { request } from "./request";

export type DriverProfile = {
  id: string;
  vehicle: string;
  status: "OFFLINE" | "ONLINE" | "BUSY";
  rideProduct: string;
  approvalStatus: string;
  approvalNote: string | null;
  bookings?: Job[];
};

/**
 * A job as the server sends it, in one of two shapes (lib/driver-view.ts).
 *
 * An open job in the feed is what a General needs to decide: the store, the
 * pickup, the area it goes to, how far, and what they earn. It carries no
 * customer and no exact drop-off, because every online General in range sees
 * it. A job this General holds (in `/api/drivers/me`) adds the customer's name
 * and number and the exact places, for the handover. Every field that only one
 * shape has is optional here, so a screen that reads the wrong one shows a
 * dash rather than crashing.
 *
 * `earnCents` is the server's figure for this General's share. It replaced a
 * total the app multiplied by its own idea of the keep rate, and the total is
 * no longer sent.
 */
export type Job = {
  id: string;
  type: string;
  /** Open jobs have no status of their own: they are all waiting. */
  status?: string;
  createdAt?: string;
  paymentStatus?: string;
  fulfillment?: string | null;
  /** The store's name, or null for a ride or a parcel. */
  store?: string | null;
  pickup?: { address?: string | null; lat?: number; lng?: number } | null;
  /** Assigned jobs only. */
  dropoff?: { address?: string | null; lat?: number; lng?: number } | null;
  /** Open jobs only: the area of the drop-off, never the street. */
  dropoffArea?: string;
  /** Open jobs only: straight-line pickup to drop-off, rounded, or null. */
  tripKm?: number | null;
  earnCents?: number;
  /** Assigned jobs only. */
  user?: { name?: string; phone?: string | null } | null;
  otpVerified?: boolean;
  pickupVerified?: boolean;
  offer?: { expiresAt: string; wave: number } | null;
  /** False while the job is offered to another General first. */
  claimable?: boolean;
};

/** Whether dispatch can see this driver right now, from the server's own rule. */
export type DispatchVisibility = {
  visible: boolean;
  reason: "visible" | "not_approved" | "offline" | "on_job" | "no_location" | "stale_location" | "imprecise_location";
  locationAgeSeconds: number | null;
  freshnessSeconds: number;
  message: string;
};

export const driverApi = {
  me: (signal?: AbortSignal) => request<{ driver: DriverProfile; onboarded: boolean; dispatch?: DispatchVisibility }>("/api/drivers/me", { signal }),

  setAvailability: (body: {
    status?: "ONLINE" | "OFFLINE";
    currentLat?: number;
    currentLng?: number;
    accuracy?: number;
    rideProduct?: string;
  }, signal?: AbortSignal) => request<{ ok: true; notice?: string }>("/api/drivers/me", {
    method: "PATCH",
    body: JSON.stringify(body),
    signal,
  }),

  jobs: (signal?: AbortSignal) => request<{ jobs: Job[]; reason?: string; offerTtlSeconds?: number }>("/api/drivers/jobs", { signal }),

  act: (bookingId: string, action: string, otp?: string, signal?: AbortSignal) =>
    request<{ ok?: boolean; booking?: Job }>("/api/drivers/jobs", {
      method: "POST",
      body: JSON.stringify({ bookingId, action, ...(otp ? { otp } : {}) }),
      signal,
    }),

  earnings: (signal?: AbortSignal) => request<{
    earnings: {
      today: { trips: number; gross: number; net: number };
      week: { trips: number; gross: number; net: number };
      allTime: { trips: number; gross: number; net: number };
      keepRate: number;
      currency: string;
    };
    /** `total` here is this General's own net for the trip, from the ledger. */
    recent: Array<{ id: string; type: string; total: number; createdAt: string | null }>;
  }>("/api/drivers/earnings", { signal }),

  registerDevice: (body: { token: string; platform: "IOS" | "ANDROID"; audience: string }, signal?: AbortSignal) =>
    request<{ device: { id: string } }>("/api/devices", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    }),

  unregisterDevice: (token: string) =>
    request<{ ok: true }>(`/api/devices?token=${encodeURIComponent(token)}`, { method: "DELETE" }),
};
