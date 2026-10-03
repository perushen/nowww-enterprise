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

export type Job = {
  id: string;
  type: string;
  status: string;
  pickup?: { address?: string; lat?: number; lng?: number } | null;
  dropoff?: { address?: string; lat?: number; lng?: number } | null;
  total: number;
  user?: { name?: string; phone?: string } | null;
  offer?: { expiresAt: string; wave: number } | null;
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
  me: () => request<{ driver: DriverProfile; onboarded: boolean; dispatch?: DispatchVisibility }>("/api/drivers/me"),

  setAvailability: (body: {
    status?: "ONLINE" | "OFFLINE";
    currentLat?: number;
    currentLng?: number;
    accuracy?: number;
    rideProduct?: string;
  }) => request<{ ok: true; notice?: string }>("/api/drivers/me", {
    method: "PATCH",
    body: JSON.stringify(body),
  }),

  jobs: () => request<{ jobs: Job[]; reason?: string; offerTtlSeconds?: number }>("/api/drivers/jobs"),

  act: (bookingId: string, action: string, otp?: string) =>
    request<{ ok?: boolean; booking?: Job }>("/api/drivers/jobs", {
      method: "POST",
      body: JSON.stringify({ bookingId, action, ...(otp ? { otp } : {}) }),
    }),

  earnings: () => request<{
    earnings: {
      today: { trips: number; gross: number; net: number };
      week: { trips: number; gross: number; net: number };
      allTime: { trips: number; gross: number; net: number };
      keepRate: number;
      currency: string;
    };
    recent: Array<{ id: string; type: string; total: number; createdAt: string }>;
  }>("/api/drivers/earnings"),

  registerDevice: (body: { token: string; platform: "IOS" | "ANDROID"; audience: string }) =>
    request<{ device: { id: string } }>("/api/devices", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  unregisterDevice: (token: string) =>
    request<{ ok: true }>(`/api/devices?token=${encodeURIComponent(token)}`, { method: "DELETE" }),
};
