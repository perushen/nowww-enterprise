/**
 * Check the things that fail an EAS build after you have queued and waited.
 *
 * Check locally observable configuration before spending a remote queue slot.
 * Remote account access, signing and file variables require EAS verification;
 * this script never substitutes local absence for remote account evidence.
 *
 *   npm run preflight:build            # checks the preview profile
 *   npm run preflight:build production
 *
 * Exit code is the number of blocking problems, so this can gate a script.
 * Warnings do not fail the configuration check. Some, such as Firebase push,
 * still prevent a complete pilot journey and must be verified on hardware.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { loadProjectEnv } from "@expo/env";

const profile = process.argv[2] || "preview";
const blocking = [];
const warnings = [];

// EAS environments are selected from the resolved build configuration, not
// from a profile's arbitrary name (for example, an internal "pilot" profile).
let buildProfile = null;
let environment = "preview";
let profileEnv = {};
try {
  const eas = JSON.parse(readFileSync("eas.json", "utf8"));
  function resolveProfile(name, chain = []) {
    if (chain.includes(name)) throw new Error("cyclic profile inheritance");
    const current = eas.build?.[name];
    if (!current || typeof current !== "object") throw new Error("missing profile");
    if (!current.extends) return current;
    const base = resolveProfile(current.extends, [...chain, name]);
    return { ...base, ...current, env: { ...base.env, ...current.env } };
  }
  try {
    buildProfile = resolveProfile(profile);
    profileEnv = buildProfile.env ?? {};
    environment = buildProfile.environment ?? (buildProfile.distribution === "store" || (!buildProfile.distribution && !buildProfile.developmentClient)
      ? "production" : buildProfile.developmentClient ? "development" : "preview");
  } catch {
    blocking.push(`eas.json has no valid "${profile}" build profile (check its extends chain).`);
  }
  const ios = eas.submit?.production?.ios ?? {};
  if (Object.values(ios).some(value => typeof value === "string" && value.startsWith("REPLACE_"))) {
    warnings.push("eas.json still has REPLACE_ placeholders under submit.production.ios — `eas submit` will fail, `eas build` will not.");
  }
} catch {
  blocking.push("eas.json is missing or is not valid JSON.");
}
const buildEnv = { ...process.env, ...profileEnv };
const developmentClient = Boolean(buildProfile?.developmentClient);
// Android release tasks invoke `export:embed --dev false`, which defaults to
// production dotenv files even for an internal preview APK. Development clients
// use development mode. SDK 57 preserves explicit shell/profile NODE_ENV values.
// Pass the same private bundle context to auth checks and config resolution.
buildEnv.NODE_ENV ||= developmentClient ? "development" : "production";
try {
  loadProjectEnv(process.cwd(), { systemEnv: buildEnv, mode: buildEnv.NODE_ENV, silent: true, force: true });
} catch {
  // Loader errors may contain environment-file contents or names. Keep those
  // details private, and fail rather than checking a partially loaded context.
  blocking.push("The Expo environment files could not be loaded. Check them privately; no values are printed here.");
}

function resolvedConfig() {
  try {
    const raw = execFileSync("npx", ["expo", "config", "--type", "public", "--json"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024,
      env: buildEnv, timeout: 30_000,
    });
    return JSON.parse(raw);
  } catch {
    // Child output can contain resolved public config/credentials; do not
    // repeat it in a build report. Resolve the config privately to diagnose it.
    blocking.push("The Expo config does not resolve. Check `expo config` privately; no config values are printed here.");
    return null;
  }
}

const config = resolvedConfig();

if (config) {
  const projectId = config.extra?.eas?.projectId;
  if (!projectId || (typeof projectId === "string" && projectId.startsWith("replace-"))) {
    // Resolve the existing project before queueing; never create a replacement
    // project just because its binding is missing in this local context.
    blocking.push(
      "The existing EAS project UUID is missing or still a placeholder. Persist its real identifier in "
        + "app.json extra.eas.projectId, or set EAS_PROJECT_ID in the shell that queues the build. "
        + "EAS resolves the linked project before queueing; a remote environment variable alone cannot establish that initial link.",
    );
  } else if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(projectId)) {
    blocking.push("EAS project id must be the real Expo project UUID. Reuse the existing project's identifier; do not invent one.");
  }
  if (!config.android?.package || !config.ios?.bundleIdentifier) {
    blocking.push("An Android package and an iOS bundle identifier are both required.");
  }
  // SDK 53+ can resolve an organisation's owner from the project UUID. An
  // explicit owner must match remotely, so do not guess one for SDK 57.
  if (!config.updates?.url) {
    warnings.push("No update URL (EAS_UPDATE_URL). Over-the-air updates are off, so a fix needs a new build.");
  }
  if (!config.android?.googleServicesFile) {
    warnings.push(
      "No google-services.json here and no GOOGLE_SERVICES_JSON file variable in this shell. Remote EAS file variables remain unverified. "
        + "Android push will not work in a build that has neither; on EAS, upload it as a file-type "
        + "environment variable named GOOGLE_SERVICES_JSON.",
    );
  } else if (!existsSync(config.android.googleServicesFile)) {
    blocking.push("The configured google-services.json Firebase file does not exist in this build context. Supply the actual file through EAS file variables.");
  } else {
    try {
      const firebase = JSON.parse(readFileSync(config.android.googleServicesFile, "utf8"));
      const matchesApp = firebase.client?.some(client => client.client_info?.android_client_info?.package_name === config.android.package);
      if (!matchesApp || !firebase.project_info?.project_number) {
        blocking.push("The Firebase Android file does not describe this app's package and sender project. Download the correct file from Firebase; its values are not printed.");
      } else {
        warnings.push("The local Firebase Android file matches this package and sender. EAS upload/file-variable delivery and Expo FCM delivery credentials remain unverified. A Git-ignored local file must be supplied separately to the selected EAS environment; device push still needs a handset check.");
      }
    } catch {
      blocking.push("The configured Firebase Android file is not valid JSON.");
    }
  }
}

/** The host the built app will actually talk to, per the profile being built. */
const apiUrl = profileEnv.EXPO_PUBLIC_API_URL || config?.extra?.apiUrl;

/**
 * Sign-in. Without both of these the app builds, installs and lets people
 * browse, and every sign-in, order and ride fails -- the account screen can
 * only say the build was misconfigured. They are inlined at build time, so a
 * missing one cannot be fixed after the fact by anything but a new build.
 *
 * This checks shell, profile and Expo dotenv values. Remote EAS variables are
 * visible only when provided, for example through `eas env:exec`; secret file
 * variables cannot be downloaded by that command. Values are never printed.
 */
for (const name of ["EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY"]) {
  if (typeof buildEnv[name] === "string" && buildEnv[name].trim()) continue;
  const where = `Set it as an EAS environment variable for the "${environment}" environment `
    + `(expo.dev > project > Environment variables, or \`eas env:create --environment ${environment} --name ${name}\`), `
    + `then check with \`eas env:exec ${environment} "npm run preflight:build ${profile}"\`.`;
  if (!developmentClient) {
    blocking.push(`${name} is not set in this local build context; remote EAS variables remain unverified. Without it nobody can sign in; only browsing works. ${where}`);
  } else {
    warnings.push(`${name} is not set, so sign-in is off in this build. ${where}`);
  }
}

// A server credential in an EXPO_PUBLIC variable would be shipped to every
// installed client. Examine only its type; never print any key or payload.
const supabaseKey = buildEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";
let serverKey = supabaseKey.startsWith("sb_secret_");
try {
  const payload = JSON.parse(Buffer.from(supabaseKey.split(".")[1] ?? "", "base64url").toString());
  serverKey ||= payload.role === "service_role";
} catch { /* Non-JWT public keys have no role payload. */ }
if (serverKey) blocking.push("EXPO_PUBLIC_SUPABASE_ANON_KEY contains a server credential. Use the project's public anon/publishable key; do not expose a service-role key in a mobile build.");

/**
 * Reach the API the build is pointed at. A build against a host that does not
 * answer produces an app that installs, opens, and fails on every screen --
 * which reads as the app being broken rather than misconfigured.
 */
if (apiUrl) {
  let url;
  try { url = new URL(apiUrl); } catch { blocking.push("The API URL is not a valid absolute URL."); }
  const loopback = url && (url.hostname === "localhost" || url.hostname === "[::1]" || /^127\./.test(url.hostname));
  if (url && (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash)) {
    blocking.push("The API URL must be an HTTP(S) URL without credentials, query parameters or a fragment.");
  } else if (loopback && !developmentClient) {
    blocking.push(`${profile} points at a loopback API. On a phone, localhost is the phone.`);
  } else if (url && !loopback) {
    try {
      const res = await fetch(`${apiUrl.replace(/\/$/, "")}/api/health`, {
        signal: AbortSignal.timeout(20000),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok || body.db !== "up" || body.service !== "nowww-enterprise") {
        blocking.push(`The API health check failed (HTTP ${res.status}, database ${body?.db === "up" ? "up" : "down or unknown"}). It must identify nowww-enterprise with its database up.`);
      } else {
        console.log(`  API ${url.origin} is up (db up).`);
        if (body.enterprise?.readinessStatus && body.enterprise.readinessStatus !== "READY") {
          warnings.push(`The API reports readinessStatus ${body.enterprise.readinessStatus}. The app will build and install; some journeys will not complete.`);
        }
      }
    } catch {
      blocking.push("The API could not be reached. Check network access and its health endpoint; no URL credentials are printed.");
    }
  }
} else {
  blocking.push("No API URL for this profile, so the app would not know where to talk to.");
}

console.log(`\nPreflight for the "${profile}" profile\n`);
for (const w of warnings) console.log(`  WARN  ${w}`);
for (const b of blocking) console.log(`  BLOCK ${b}`);
if (!warnings.length && !blocking.length) console.log("  Nothing to report.");
console.log(
  `\n${blocking.length} blocking, ${warnings.length} warning${warnings.length === 1 ? "" : "s"}.`
    + (blocking.length ? " Resolve the blocking local checks or verify the selected EAS environment before queueing.\n" : " Local configuration checks passed; EAS account/signing credentials and device behavior remain unverified.\n"),
);
process.exit(blocking.length);
