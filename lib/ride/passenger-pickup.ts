import { freshLocation } from "@/lib/dispatch";
import { haversineKm } from "@/lib/ride/geo";

type Position = Parameters<typeof freshLocation>[0];
type General = Position & { approvalStatus: string; plate: string | null };
type Ride = {
  status: string;
  paymentStatus: string;
  pickup: unknown;
  pickupVerified: boolean;
  otpVerified: boolean;
  driver?: General | null;
};

export function passengerPickupState(ride: Ride, now = Date.now()) {
  if (ride.status !== "ASSIGNED" || ride.paymentStatus !== "PAID" || ride.pickupVerified || ride.otpVerified || !ride.driver) return "unavailable" as const;
  const driver = ride.driver;
  if (driver.approvalStatus !== "APPROVED" || !driver.plate?.trim()) return "vehicle_unverified" as const;
  const pickup = ride.pickup as { lat?: unknown; lng?: unknown } | null;
  if (!pickup || typeof pickup.lat !== "number" || typeof pickup.lng !== "number" ||
      !Number.isFinite(pickup.lat) || !Number.isFinite(pickup.lng) ||
      Math.abs(pickup.lat) > 90 || Math.abs(pickup.lng) > 180) return "unavailable" as const;
  if (!freshLocation(driver, now)) return "location_unverified" as const;
  return haversineKm({ lat: pickup.lat, lng: pickup.lng }, { lat: driver.currentLat!, lng: driver.currentLng! }) <= 0.5 ?
    "near_pickup" as const : "on_the_way" as const;
}
