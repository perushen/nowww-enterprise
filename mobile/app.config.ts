import type { ExpoConfig, ConfigContext } from "expo/config";

const nowwwExpoConfig = ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "nowww",
  slug: "nowww",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/nowww-icon.png",
  scheme: "nowww",
  userInterfaceStyle: "dark",
  // The new architecture is the default from SDK 57 and the key was dropped
  // from ExpoConfig, so declaring it is now a type error rather than a setting.
  // The splash screen moved out of the top-level config and into the
  // expo-splash-screen plugin; the same values are declared there.
  ios: {
    supportsTablet: true,
    bundleIdentifier: "co.za.nowww.app",
    infoPlist: {
      NSLocationWhenInUseUsageDescription:
        "NOWWW uses your location to offer you nearby jobs and to guide you to pickups.",
      NSLocationAlwaysAndWhenInUseUsageDescription:
        "NOWWW shares your location with the customer only while you are on an active job.",
      // Remote notification is what lets an offer arrive with the screen off.
      UIBackgroundModes: ["location", "remote-notification"],
    },
    config: {
      usesNonExemptEncryption: false,
    },
  },
  android: {
    package: "co.za.nowww.app",
    adaptiveIcon: {
      backgroundColor: "#0a0a0a",
      foregroundImage: "./assets/nowww-icon.png",
    },
    permissions: [
      "ACCESS_COARSE_LOCATION",
      "ACCESS_FINE_LOCATION",
      // A General is driving with the screen off. Without background location
      // the customer sees a position frozen at the moment the app was hidden.
      "ACCESS_BACKGROUND_LOCATION",
      "FOREGROUND_SERVICE",
      "FOREGROUND_SERVICE_LOCATION",
      "POST_NOTIFICATIONS",
      "INTERNET",
    ],
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          {
            scheme: "https",
            host: "www.nowww.co.za",
            pathPrefix: "/",
          },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  web: {
    favicon: "./assets/favicon.png",
    bundler: "metro",
  },
  plugins: [
    "expo-router",
    [
      "expo-splash-screen",
      {
        image: "./assets/nowww-icon.png",
        resizeMode: "contain",
        backgroundColor: "#0a0a0a",
      },
    ],
    // Session tokens live in the platform keystore, never in AsyncStorage.
    "expo-secure-store",
    [
      "expo-location",
      {
        locationAlwaysAndWhenInUsePermission:
          "NOWWW shares your location with the customer only while you are on an active job.",
        locationWhenInUsePermission:
          "NOWWW uses your location to offer you nearby jobs and to guide you to pickups.",
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
    [
      "expo-notifications",
      {
        icon: "./assets/nowww-icon.png",
        color: "#0a0a0a",
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    apiUrl:
      process.env.EXPO_PUBLIC_API_URL ||
      process.env.API_URL ||
      "https://nowww-enterprise.vercel.app",
    eas: {
      projectId: process.env.EAS_PROJECT_ID || "replace-with-eas-project-id",
    },
  },
  owner: process.env.EXPO_OWNER,
  runtimeVersion: {
    policy: "appVersion",
  },
  updates: {
    url: process.env.EAS_UPDATE_URL,
  },
});

export default nowwwExpoConfig;
