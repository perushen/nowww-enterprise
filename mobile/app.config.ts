import type { ExpoConfig, ConfigContext } from "expo/config";

const nowwwExpoConfig = ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "nowww",
  slug: "nowww",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/nowww-icon.png",
  scheme: "nowww",
  userInterfaceStyle: "automatic",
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
        /**
         * Both hosts. The apex is the canonical one -- it is what the DNS
         * points at, what NEXT_PUBLIC_APP_URL names and what every link this
         * platform sends out carries -- and it was missing, so exactly the
         * links customers actually receive opened in a browser instead of the
         * app. `www` is kept because it resolves too and somebody will type it.
         */
        data: [
          { scheme: "https", host: "nowww.co.za", pathPrefix: "/" },
          { scheme: "https", host: "www.nowww.co.za", pathPrefix: "/" },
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
        // nowww.co.za's wordmark on its background, light and dark, so the
        // app does not open on a black screen and then turn light. The marks
        // are the site's own (public/email). The white icon is not used here:
        // on a light background it would be invisible.
        image: "./assets/splash-lockup-ink.png",
        imageWidth: 200,
        resizeMode: "contain",
        backgroundColor: "#f6f7f9",
        dark: { image: "./assets/splash-lockup-white.png", backgroundColor: "#101418" },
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
    [
      "expo-image-picker",
      {
        /**
         * Both strings say what the document is for and who sees it.
         *
         * A permission prompt is the only place most people read why an app
         * wants their camera, and "NOWWW would like to access your camera" tells
         * them nothing they can weigh. An identity document is the most
         * sensitive thing this platform asks for, so the ask names the purpose
         * and the audience.
         */
        photosPermission:
          "NOWWW uses your photo library so you can submit your ID or licence for approval. Only NOWWW operators reviewing your application can open it.",
        cameraPermission:
          "NOWWW uses your camera so you can photograph your ID or licence for approval. Only NOWWW operators reviewing your application can open it.",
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
      "https://nowww.co.za",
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
