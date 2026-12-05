type RideEnv = Record<string, string | undefined>;

/** Test bookings are labelled on the server. Live passenger intake needs a
 * separate release decision; turning on parcel/delivery does not open it. */
export function passengerIntakeAllowed(log: unknown, env: RideEnv = process.env) {
  if (log !== null && typeof log === "object" && !Array.isArray(log) &&
      (log as { testMode?: unknown }).testMode === true) return true;
  return env.NOWWW_LIVE_TRANSPORT === "true" && env.NOWWW_LIVE_PASSENGER_RIDES === "true";
}
