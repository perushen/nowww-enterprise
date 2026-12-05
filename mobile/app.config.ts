/// <reference types="node" />
// This file runs in Node when the config is resolved, never in the app, and
// the base tsconfig no longer includes Node's types by default.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ExpoConfig, ConfigContext } from "expo/config";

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

const appBundleIdentifier = "co.za.nowww.app";
const testFlightQaProfile = "ios-testflight-qa";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function httpsOrigin(raw: string | undefined): string | undefined {
  try {
    const url = new URL(raw ?? "");
    if (url.protocol !== "https:" || url.pathname !== "/" || url.username || url.password ||
      url.port || url.search || url.hash) return;
    return url.origin;
  } catch { return; }
}

function publicSupabaseKey(raw: string | undefined): boolean {
  if (/^sb_publishable_[a-zA-Z0-9_-]{16,}$/.test(raw ?? "")) return true;
  try {
    const [header, body, signature, ...rest] = (raw ?? "").split(".");
    return !!(header && body && signature && !rest.length &&
      JSON.parse(Buffer.from(body, "base64url").toString()).role === "anon");
  } catch { return false; }
}

export function resolveIosTestFlightQa(
  env: NodeJS.ProcessEnv,
  defaultProjectId: string | undefined,
) {
  const mode = env.NOWWW_IOS_QA_BUILD;
  if (!mode || mode === "false") {
    if (env.EAS_BUILD_PROFILE === testFlightQaProfile) {
      throw new Error("The iOS TestFlight QA profile requires explicit QA build mode.");
    }
    return undefined;
  }
  if (mode !== "true" || (env.EAS_BUILD_PLATFORM && env.EAS_BUILD_PLATFORM !== "ios") ||
    (env.EAS_BUILD_PROFILE && env.EAS_BUILD_PROFILE !== testFlightQaProfile)) {
    throw new Error("iOS TestFlight QA mode is restricted to the iOS QA profile.");
  }
  const bundleIdentifier = env.NOWWW_IOS_QA_BUNDLE_ID;
  if (!bundleIdentifier || !/^co\.za\.nowww\.app\.qa(?:\.[a-z0-9-]+)*$/.test(bundleIdentifier)) {
    throw new Error("Supply the approved separate NOWWW iOS QA bundle identifier.");
  }
  const apiOrigin = httpsOrigin(env.EXPO_PUBLIC_API_URL);
  const authOrigin = httpsOrigin(env.EXPO_PUBLIC_SUPABASE_URL);
  const productionAuth = httpsOrigin(env.NOWWW_IOS_PRODUCTION_AUTH_ORIGIN);
  const productionHost = (origin: string) =>
    /^(?:https:\/\/)(?:(?:www\.)?nowww\.co\.za|nowww-enterprise(?:-[a-z0-9-]+)?\.vercel\.app)$/.test(origin);
  if (!productionAuth || !apiOrigin || apiOrigin !== httpsOrigin(env.NOWWW_IOS_QA_API_ORIGIN) ||
    apiOrigin === productionAuth || productionHost(apiOrigin) ||
    !authOrigin || authOrigin !== httpsOrigin(env.NOWWW_IOS_QA_AUTH_ORIGIN) ||
    authOrigin === productionAuth || productionHost(authOrigin) || !publicSupabaseKey(env.EXPO_PUBLIC_SUPABASE_ANON_KEY)) {
    throw new Error("Supply approved isolated QA API and Auth origins and a public Auth key.");
  }
  const projectId = env.EAS_PROJECT_ID;
  const productionProject = env.NOWWW_IOS_PRODUCTION_EAS_PROJECT_ID;
  if (!projectId || !uuid.test(projectId) || !productionProject || !uuid.test(productionProject) ||
    projectId.toLowerCase() === productionProject.toLowerCase() ||
    projectId.toLowerCase() === defaultProjectId?.toLowerCase() ||
    projectId.toLowerCase() !== env.NOWWW_IOS_QA_EAS_PROJECT_ID?.toLowerCase()) {
    throw new Error("Supply the explicitly approved separate QA Expo project ID.");
  }
  return { bundleIdentifier, apiOrigin, projectId };
}

const nowwwExpoConfig = ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  const qa = resolveIosTestFlightQa(process.env, config.extra?.eas?.projectId);
  return {
  ...config,
  name: qa ? "NOWWW QA" : "nowww",
  slug: "nowww",
  version: "1.0.0",
  orientation: "portrait",
  // Opaque, on the brand's dark background. The white mark on transparency
  // (nowww-icon.png) is what Android's adaptive icon wants, but iOS flattens
  // transparency onto white, which left a white mark on a white tile.
  icon: "./assets/app-icon.png",
  scheme: qa ? "nowww-qa" : "nowww",
  userInterfaceStyle: "automatic",
  // The new architecture is the default from SDK 57 and the key was dropped
  // from ExpoConfig, so declaring it is now a type error rather than a setting.
  // The splash screen moved out of the top-level config and into the
  // expo-splash-screen plugin; the same values are declared there.
  ios: {
    supportsTablet: true,
    bundleIdentifier: qa?.bundleIdentifier ?? appBundleIdentifier,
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
    apiUrl: qa?.apiOrigin ?? (process.env.EXPO_PUBLIC_API_URL || process.env.API_URL || "https://nowww.co.za"),
    eas: {
      ...config.extra?.eas,
      projectId: qa?.projectId ?? (process.env.EAS_PROJECT_ID || config.extra?.eas?.projectId),
    },
  },
  owner: process.env.EXPO_OWNER || config.owner,
  runtimeVersion: {
    policy: "appVersion",
  },
  updates: {
    url: qa ? undefined : process.env.EAS_UPDATE_URL,
  },
  };
};

export default nowwwExpoConfig;
