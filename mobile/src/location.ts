import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { driverApi } from "./driver-api";
import { colors } from "./theme";

/**
 * Location reporting.
 *
 * The web driver page relies on the tab being open, which is why it tells
 * drivers to keep the screen on. A phone in a cradle with the screen off is the
 * normal case, so tracking has to survive backgrounding or the customer sees a
 * position frozen at the moment the app was hidden.
 *
 * Reporting only runs while the driver is online. Location is operational data,
 * not something to collect because it is available.
 */

export const LOCATION_TASK = "nowww-driver-location";

/** Matches the server's own freshness and accuracy limits. */
export const REPORT_INTERVAL_MS = 20_000;
/**
 * Zero, so reports follow the clock rather than movement. At 50 m a General
 * waiting at a rank -- the one who should get the next job -- sent nothing,
 * and dispatch stopped seeing them once their last fix was 90 s old.
 */
export const REPORT_DISTANCE_M = 0;
/** The fewest milliseconds between two reports, however often the OS delivers. */
const MIN_REPORT_GAP_MS = 15_000;
let lastReportAt = 0;
const MAX_ACCURACY_M = 200;

/**
 * Send one fix. A rejected or failed report is dropped rather than queued: a
 * stale position is worse than none, and the server treats missing telemetry as
 * "unknown" rather than as "here".
 */
export async function reportPosition(coords: {
  latitude: number; longitude: number; accuracy?: number | null;
}) {
  const accuracy = coords.accuracy ?? MAX_ACCURACY_M;
  // The server rejects anything worse; sending it wastes the driver's data.
  if (!Number.isFinite(accuracy) || accuracy > MAX_ACCURACY_M) return false;
  // iOS ignores the time interval and can deliver fixes every second; the
  // server rate-limits telemetry, and the driver pays for the data.
  if (Date.now() - lastReportAt < MIN_REPORT_GAP_MS) return true;
  lastReportAt = Date.now();
  try {
    await driverApi.setAvailability({
      currentLat: coords.latitude,
      currentLng: coords.longitude,
      accuracy: Math.max(0, Math.round(accuracy)),
    });
    return true;
  } catch {
    return false;
  }
}

TaskManager.defineTask(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const { locations } = data as { locations: Location.LocationObject[] };
  const latest = locations?.[locations.length - 1];
  if (!latest) return;
  await reportPosition(latest.coords);
});

export type LocationReadiness =
  | { ok: true; background: boolean }
  | { ok: false; reason: "foreground_denied" | "services_off"; detail: string };

/**
 * Ask for what is needed to go online.
 *
 * Foreground permission is required — the server will not let an approved
 * driver go online without a fresh fix. Background is requested separately and
 * its absence is reported rather than hidden, because it changes what the
 * customer sees.
 */
export async function prepareTracking(): Promise<LocationReadiness> {
  const enabled = await Location.hasServicesEnabledAsync();
  if (!enabled) {
    return { ok: false, reason: "services_off", detail: "Turn on location services to go online" };
  }

  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) {
    return { ok: false, reason: "foreground_denied", detail: "NOWWW needs your location to offer you jobs" };
  }

  let background = false;
  try {
    const result = await Location.requestBackgroundPermissionsAsync();
    background = result.granted;
  } catch {
    background = false;
  }
  return { ok: true, background };
}

export async function startTracking(background: boolean) {
  const alreadyRunning = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  if (alreadyRunning || !background) return background && alreadyRunning;

  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: REPORT_INTERVAL_MS,
    distanceInterval: REPORT_DISTANCE_M,
    pausesUpdatesAutomatically: false,
    // Android requires a visible notification for background location. Saying
    // plainly what is happening is both a platform requirement and the honest
    // thing to show someone whose location is being shared.
    foregroundService: {
      notificationTitle: "NOWWW is online",
      notificationBody: "Sharing your location so customers can track their order.",
      notificationColor: colors.primary,
    },
  });
  return true;
}

export async function stopTracking() {
  const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  if (running) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
}

/** One immediate fix, for going online or refreshing while the app is open. */
export async function currentPosition() {
  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return position.coords;
}
