import Constants from "expo-constants";
import { Platform } from "react-native";

/**
 * Where the API is. A module of its own because both api.ts and request.ts
 * need it and api.ts imports request.ts: reading it from api.ts made the two
 * import each other, which Metro warns can leave a value uninitialised.
 *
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
