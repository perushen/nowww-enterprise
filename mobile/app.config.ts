/// <reference types="node" />
// This file runs in Node when the config is resolved, never in the app, and
// the base tsconfig no longer includes Node's types by default.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ExpoConfig, ConfigContext } from "expo/config";
import { NOWWW_NATIVE_APP_LINK_PATHS } from "./src/native-app-links";

/**
 * Android push needs Firebase's google-services.json, which the owner creates
 * in the Firebase console. Naming a file that is not there fails the build, so
 * it is only declared once it exists; until then a build works and push on
 * Android simply has no sender.
 *
 * The file is ignored by git, and EAS uploads only what git would, so a cloud
 * build gets it from a file-type EAS environment variable, GOOGLE_SERVICES_JSON,
 * whose value on the build server is the path to the uploaded file.
 */
const googleServicesFileIn = (projectRoot: string) =>
  process.env.GOOGLE_SERVICES_JSON ||
  (existsSync(join(projectRoot, "google-services.json")) ? "./google-services.json" : undefined);

const nowwwExpoConfig = ({ config, projectRoot }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "nowww",
  slug: "nowww",
  version: "1.0.0",
  orientation: "portrait",
  // Opaque, on the brand's dark background. The white mark on transparency
  // (nowww-icon.png) is what Android's adaptive icon wants, but iOS flattens
  // transparency onto white, which left a white mark on a white tile.
  icon: "./assets/app-icon.png",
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
    googleServicesFile: googleServicesFileIn(projectRoot),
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
         * Never claim all HTTPS paths. A catch-all App Link intercepts
         * /checkout/x402, wallet OAuth handoffs, sign-in and merchant links,
         * then opens the native app without the web wallet signing UI.
         * Exact paths for routes implemented by Expo Router preserve useful
         * app links and leave crypto checkout in a real browser.
         */
        data: ["nowww.co.za", "www.nowww.co.za"].flatMap(host =>
          NOWWW_NATIVE_APP_LINK_PATHS.map(path => ({ scheme: "https", host, path })),
        ),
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
        // The plugin otherwise fills the older "always" key with its generic
        // "Allow nowww to access your location", which iOS can still show.
        locationAlwaysPermission:
          "NOWWW shares your location with the customer only while you are on an active job.",
        // Nothing here reads motion activity, so the app does not ask for it.
        motionUsagePermission: false,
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
         * The string says what the document is for and who sees it.
         *
         * A permission prompt is the only place most people read why an app
         * wants their photos, and "NOWWW would like to access your photos" tells
         * them nothing they can weigh. An identity document is the most
         * sensitive thing this platform asks for, so the ask names the purpose
         * and the audience.
         */
        photosPermission:
          "NOWWW uses your photo library so you can submit your ID or licence for approval. Only NOWWW operators reviewing your application can open it.",
        /**
         * Documents are chosen from the library only; nothing opens the camera
         * or records sound. `false` removes the iOS usage string and blocks the
         * Android permission, so neither store review nor a user sees a request
         * the app never makes. A camera option needs cameraPermission restored.
         */
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    ...config.extra,
    apiUrl:
      process.env.EXPO_PUBLIC_API_URL ||
      process.env.API_URL ||
      "https://nowww.co.za",
    eas: {
      ...config.extra?.eas,
      projectId: process.env.EAS_PROJECT_ID || config.extra?.eas?.projectId,
    },
  },
  owner: process.env.EXPO_OWNER || config.owner,
  runtimeVersion: {
    policy: "appVersion",
  },
  updates: {
    url: process.env.EAS_UPDATE_URL,
  },
});

export default nowwwExpoConfig;
