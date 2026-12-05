import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import * as TaskManager from "expo-task-manager";
import { Linking } from "react-native";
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
let reporting = new AbortController();
let trackingTransitions: Promise<void> = Promise.resolve();

function trackingTransition<T>(operation: () => Promise<T>): Promise<T> {
  const pending = trackingTransitions.then(operation);
  trackingTransitions = pending.then(() => undefined, () => undefined);
  return pending;
}
const MAX_ACCURACY_M = 200;

/**
 * Send one fix. A rejected or failed report is dropped rather than queued: a
 * stale position is worse than none, and the server treats missing telemetry as
 * "unknown" rather than as "here".
 */
export async function reportPosition(coords: {
  latitude: number; longitude: number; accuracy?: number | null;
}, signal: AbortSignal = reporting.signal) {
  if (signal.aborted) return false;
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
    }, signal);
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
 * What the General last decided about background location, after seeing the
 * disclosure. Both stores require an in-app explanation before the system asks
 * for location in the background, and showing it on every go-online would
 * teach people to tap through it, so the answer is kept.
 *
 * "granted" means they agreed and the system agreed. "declined" means they
 * chose Not now, or agreed and then refused the system prompt, which the
 * system will not show again anyway. Device-level, like the permission itself.
 */
const DISCLOSURE_KEY = "nowww.background-location-disclosure";
type DisclosureChoice = "granted" | "declined";

async function rememberedChoice(): Promise<DisclosureChoice | null> {
  try {
    const value = await SecureStore.getItemAsync(DISCLOSURE_KEY);
    return value === "granted" || value === "declined" ? value : null;
  } catch {
    // No keystore (the web build) is treated as never having been asked.
    return null;
  }
}

async function rememberChoice(choice: DisclosureChoice) {
  await SecureStore.setItemAsync(DISCLOSURE_KEY, choice).catch(() => undefined);
}

/** Forget a Not now, so the next go-online explains and asks again. */
export async function reconsiderBackground() {
  await SecureStore.deleteItemAsync(DISCLOSURE_KEY).catch(() => undefined);
}

/**
 * Ask for what is needed to go online.
 *
 * Foreground permission is required — the server will not let an approved
 * driver go online without a fresh fix. Background is requested separately and
 * its absence is reported rather than hidden, because it changes what the
 * customer sees.
 *
 * The system prompt for background location is never the first thing the
 * General sees about it: `disclose` shows what is collected and why, and only
 * an explicit Allow goes on to the prompt. It is shown when nothing has been
 * decided yet, and again when they had allowed it but the system no longer
 * grants it, because that means it was turned off in Settings since.
 */
export async function prepareTracking(disclose: () => Promise<boolean>): Promise<LocationReadiness> {
  const enabled = await Location.hasServicesEnabledAsync();
  if (!enabled) {
    return { ok: false, reason: "services_off", detail: "Turn on location services to go online" };
  }

  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) {
    return { ok: false, reason: "foreground_denied", detail: "NOWWW needs your location to offer you jobs" };
  }

  const current = await Location.getBackgroundPermissionsAsync().catch(() => null);
  if (current?.granted) {
    await rememberChoice("granted");
    return { ok: true, background: true };
  }
  if ((await rememberedChoice()) === "declined") return { ok: true, background: false };

  if (!(await disclose())) {
    await rememberChoice("declined");
    return { ok: true, background: false };
  }

  let background = false;
  try {
    if (current && !current.canAskAgain) {
      // The system will not show its prompt again, so asking would silently
      // fail. Settings is the only place left where Allow can mean anything.
      await Linking.openSettings();
    } else {
      const result = await Location.requestBackgroundPermissionsAsync();
      background = result.granted;
    }
  } catch {
    background = false;
  }
  await rememberChoice(background ? "granted" : "declined");
  return { ok: true, background };
}

export function startTracking(background: boolean, scope?: { current: () => boolean }) {
  return trackingTransition(async () => {
    if (scope && !scope.current()) return false;
    const alreadyRunning = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
    if (!background) return false;
    if (scope && !scope.current()) return false;
    // Only a current account's authorized start opens background reporting.
    reporting = new AbortController();
    if (alreadyRunning) return true;
    try {
      await Location.startLocationUpdatesAsync(LOCATION_TASK, {
        accuracy: Location.Accuracy.High,
        timeInterval: REPORT_INTERVAL_MS,
        distanceInterval: REPORT_DISTANCE_M,
        pausesUpdatesAutomatically: false,
        foregroundService: {
          notificationTitle: "NOWWW is online",
          notificationBody: "Sharing your location so customers can track their order.",
          notificationColor: colors.primary,
        },
      });
      return true;
    } catch (error) {
      reporting.abort();
      throw error;
    }
  });
}

export function stopTracking() {
  // Queued OS callbacks stay gated until another authorized start; stopping
  // waits for an older native start before checking whether a task exists.
  reporting.abort(); lastReportAt = 0;
  return trackingTransition(async () => {
    const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
    if (running) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  });
}

/**
 * A fix sent now, before an action the server checks against where the
 * General is: confirming pickup, arriving, handing over. The server refuses
 * those on a stale position ("Update GPS at the pickup..."), and the beat may
 * be up to 20 s old, so the website sends one first and so does this. Capped
 * at 5 s: a General at the door should not wait on a slow GPS, and if no fix
 * comes the server's own answer says what to do.
 */
export async function sendFreshFix(scope?: { signal: AbortSignal; current: () => boolean }) {
  const fix = await Promise.race([
    currentPosition().catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 5_000)),
  ]);
  if (fix && (!scope || scope.current())) await reportPosition(fix, scope?.signal);
}

/** One immediate fix, for going online or refreshing while the app is open. */
export async function currentPosition() {
  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return position.coords;
}
