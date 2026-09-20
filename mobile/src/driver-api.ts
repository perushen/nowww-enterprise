import { API_BASE } from "./api";
import { accessToken } from "./session";

/**
 * The authenticated half of the API.
 *
 * Every call carries a bearer token; the server verifies it with the auth
 * service on each request. A 401 here means the session is genuinely gone, not
 * that the caller should retry with something weaker.
 */

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Shared by every authenticated caller in the app, chat included, so there is one
 * place that decides what a missing token, a timeout and a non-2xx body mean.
 */
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await accessToken();
  if (!token) throw new ApiError(401, "Sign in to continue");

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
      // A driver on a moving vehicle drops signal constantly; a request that
      // hangs forever is worse than one that fails and is retried.
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ApiError(0, "No connection. Your last action was not sent.");
  }

  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload
        ? String((payload as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return payload as T;
}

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

export const driverApi = {
  me: () => request<{ driver: DriverProfile; onboarded: boolean }>("/api/drivers/me"),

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
