import type { ExpoConfig, ConfigContext } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "nowww",
  slug: "nowww",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/nowww-icon.png",
  scheme: "nowww",
  userInterfaceStyle: "dark",
  newArchEnabled: true,
  splash: {
    image: "./assets/nowww-icon.png",
    resizeMode: "contain",
    backgroundColor: "#0a0a0a",
  },
  ios: {
    supportsTablet: true,
    bundleIdentifier: "co.za.nowww.app",
    infoPlist: {
      NSLocationWhenInUseUsageDescription:
        "nowww uses your location for rides and delivery.",
      UIBackgroundModes: ["location"],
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
  plugins: ["expo-router"],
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
