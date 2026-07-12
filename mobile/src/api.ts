import Constants from "expo-constants";
import { Platform } from "react-native";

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

export async function recommend(prompt: string, location = "Durban") {
  const res = await fetch(`${API_BASE}/api/ai/recommend`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userLocation: location,
      city: "Durban",
      preferences: [prompt],
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "AI request failed");
  return data;
}

export async function createBooking(body: {
  type: string;
  total: number;
  pickup?: object;
  dropoff?: object;
  userName?: string;
  userEmail?: string;
  userPhone?: string;
  aiAgentLog?: object;
}) {
  const res = await fetch(`${API_BASE}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Booking failed");
  return data as { booking: { id: string; status: string; total: number } };
}

export async function listBookings() {
  const res = await fetch(`${API_BASE}/api/bookings`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Failed to load orders");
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
  const res = await fetch(`${API_BASE}/api/bookings/${id}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Not found");
  return data.booking;
}

export async function checkout(bookingId: string) {
  const res = await fetch(`${API_BASE}/api/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bookingId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Checkout failed");
  return data as { mode: string; url?: string; booking?: unknown };
}

export async function health() {
  const res = await fetch(`${API_BASE}/api/health`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Health failed");
  return data;
}
