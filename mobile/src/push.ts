import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { driverApi } from "./driver-api";

/**
 * Push registration.
 *
 * An offer lapses in well under a minute. Without this the driver only sees it
 * by having the app open and looking, which is not a dispatch system.
 */

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    // A job offer is the whole point of the app being installed.
    shouldSetBadge: false,
  }),
});

/**
 * Who the device is registered for. The server sends each notification to
 * every device of its user whatever this says; it is recorded so an operator
 * can tell a General's work phone from a customer's.
 */
export type PushAudience = "driver" | "merchant" | "customer";

/** The token this launch registered, so signing out can retire it. */
let registered: string | null = null;

export type PushRegistration =
  | { ok: true; token: string }
  | { ok: false; reason: "simulator" | "denied" | "unconfigured" | "failed"; detail?: string };

/**
 * Ask for permission, get a token, tell the server.
 *
 * Every failure is reported honestly rather than swallowed: a driver who thinks
 * they are reachable and is not will miss work and blame the platform.
 */
export async function registerForPush(audience: PushAudience): Promise<PushRegistration> {
  if (!Device.isDevice) {
    return { ok: false, reason: "simulator", detail: "Push needs a physical device" };
  }

  if (Platform.OS === "android") {
    // Without a channel Android silently drops the notification. These names are
    // the ones the server sends as channelId — see pushPolicyFor in
    // lib/push/transports.ts — so they have to agree.
    await Notifications.setNotificationChannelAsync("offers", {
      name: "Job offers",
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      sound: "default",
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    // A message matters, but it must not buzz like a dispatch alert or people
    // learn to ignore dispatch alerts.
    await Notifications.setNotificationChannelAsync("messages", {
      name: "Messages",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
      // The copy is deliberately generic — "sent a message about your order" —
      // so it is safe on a lock screen a passenger can see.
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationChannelAsync("updates", {
      name: "Order updates",
      importance: Notifications.AndroidImportance.DEFAULT,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }

  const existing = await Notifications.getPermissionsAsync();
  let granted = existing.granted;
  if (!granted && existing.canAskAgain) {
    const asked = await Notifications.requestPermissionsAsync();
    granted = asked.granted;
  }
  if (!granted) {
    return { ok: false, reason: "denied", detail: "Notifications are turned off for NOWWW" };
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;
  if (!projectId || projectId === "replace-with-eas-project-id") {
    return { ok: false, reason: "unconfigured", detail: "This build has no EAS project id" };
  }

  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await driverApi.registerDevice({
      token,
      platform: Platform.OS === "ios" ? "IOS" : "ANDROID",
      audience,
    });
    registered = token;
    return { ok: true, token };
  } catch (e) {
    return { ok: false, reason: "failed", detail: e instanceof Error ? e.message : "Registration failed" };
  }
}

/**
 * Stop this device receiving notifications, e.g. on sign-out. Without a token,
 * the one this launch registered: a phone handed to someone else must not keep
 * showing the previous person's order updates.
 */
export async function unregisterPush(token: string | null = registered) {
  if (!token) return;
  try {
    await driverApi.unregisterDevice(token);
    if (token === registered) registered = null;
  } catch {
    // Signing out locally still has to succeed even if the server is unreachable.
  }
}
