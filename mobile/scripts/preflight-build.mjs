/**
 * Check the things that fail an EAS build after you have queued and waited.
 *
 * A remote build reports a placeholder project id, an unreachable API host or
 * a missing credential only once it has started, which costs a queue slot and
 * ten minutes each time. All of it is knowable here in a couple of seconds.
 *
 *   npm run preflight:build            # checks the preview profile
 *   npm run preflight:build production
 *
 * Exit code is the number of blocking problems, so this can gate a script.
 * Warnings do not fail: they are things that are fine for an internal build
 * and not for a store submission, and the difference matters.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const profile = process.argv[2] || "preview";
const blocking = [];
const warnings = [];

function resolvedConfig() {
  try {
    const raw = execFileSync("npx", ["expo", "config", "--type", "public", "--json"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024,
    });
    return JSON.parse(raw);
  } catch (e) {
    blocking.push(`The Expo config does not resolve at all: ${String(e).split("\n")[0]}`);
    return null;
  }
}

const config = resolvedConfig();

if (config) {
  const projectId = config.extra?.eas?.projectId;
  if (!projectId || projectId.startsWith("replace-")) {
    // Still blocking rather than a warning: a build without it is rejected
    // after queueing, and a build that got through would have no push at all.
    blocking.push(
      "EAS project id is still the placeholder. Run `eas init`, or set EAS_PROJECT_ID in the shell "
        + "that runs `eas build`: it is read before upload, so an EAS environment variable alone does not reach it. "
        + "Without it the build is rejected after queueing, not before.",
    );
  }
  if (!config.android?.package || !config.ios?.bundleIdentifier) {
    blocking.push("An Android package and an iOS bundle identifier are both required.");
  }
  if (!config.owner) {
    warnings.push("No `owner` set (EXPO_OWNER). Fine for a personal account; required for an organisation.");
  }
  if (!config.updates?.url) {
    warnings.push("No update URL (EAS_UPDATE_URL). Over-the-air updates are off, so a fix needs a new build.");
  }
  if (!config.android?.googleServicesFile) {
    warnings.push(
      "No google-services.json here and no GOOGLE_SERVICES_JSON file variable in this shell. "
        + "Android push will not work in a build that has neither; on EAS, upload it as a file-type "
        + "environment variable named GOOGLE_SERVICES_JSON.",
    );
  }
}

/** The host the built app will actually talk to, per the profile being built. */
let apiUrl = config?.extra?.apiUrl;
/** Variables the profile sets in eas.json, and the EAS environment it builds in. */
let profileEnv = {};
let environment = profile;
if (existsSync("eas.json")) {
  try {
    const eas = JSON.parse(readFileSync("eas.json", "utf8"));
    profileEnv = eas.build?.[profile]?.env ?? {};
    environment = eas.build?.[profile]?.environment ?? profile;
    const fromProfile = profileEnv.EXPO_PUBLIC_API_URL;
    if (fromProfile) apiUrl = fromProfile;
    else if (!eas.build?.[profile]) blocking.push(`eas.json has no "${profile}" build profile.`);

    const ios = eas.submit?.production?.ios ?? {};
    if (Object.values(ios).some((v) => typeof v === "string" && v.startsWith("REPLACE_"))) {
      // A warning, not blocking: it stops `eas submit`, never `eas build`.
      warnings.push("eas.json still has REPLACE_ placeholders under submit.production.ios — `eas submit` will fail, `eas build` will not.");
    }
  } catch {
    blocking.push("eas.json is not valid JSON.");
  }
}

/**
 * Sign-in. Without both of these the app builds, installs and lets people
 * browse, and every sign-in, order and ride fails -- the account screen can
 * only say the build was misconfigured. They are inlined at build time, so a
 * missing one cannot be fixed after the fact by anything but a new build.
 *
 * EAS environment variables live on EAS, not here, so this sees them only when
 * run through `eas env:exec`. Only presence is checked; values are not printed.
 */
for (const name of ["EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY"]) {
  if (process.env[name] || profileEnv[name]) continue;
  const where = `Set it as an EAS environment variable for the "${environment}" environment `
    + `(expo.dev > project > Environment variables, or \`eas env:create --environment ${environment} --name ${name}\`), `
    + `then check with \`eas env:exec ${environment} "npm run preflight:build ${profile}"\`.`;
  if (profile === "preview" || profile === "production") {
    blocking.push(`${name} is not set. Without it nobody can sign in; only browsing works. ${where}`);
  } else {
    warnings.push(`${name} is not set, so sign-in is off in this build. ${where}`);
  }
}

/**
 * Reach the API the build is pointed at. A build against a host that does not
 * answer produces an app that installs, opens, and fails on every screen --
 * which reads as the app being broken rather than misconfigured.
 */
if (apiUrl) {
  if (/localhost|127\.0\.0\.1/.test(apiUrl) && profile !== "development") {
    blocking.push(`${profile} points at ${apiUrl}. On a phone, localhost is the phone.`);
  } else if (!/localhost|127\.0\.0\.1/.test(apiUrl)) {
    try {
      const res = await fetch(`${apiUrl.replace(/\/$/, "")}/api/health`, {
        signal: AbortSignal.timeout(20000),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        blocking.push(`${apiUrl}/api/health answered ${res.status}. The built app would fail on every screen.`);
      } else {
        console.log(`  API ${apiUrl} is up (db ${body.db}).`);
        if (body.enterprise?.readinessStatus && body.enterprise.readinessStatus !== "READY") {
          warnings.push(`The API reports readinessStatus ${body.enterprise.readinessStatus}. The app will build and install; some journeys will not complete.`);
        }
      }
    } catch (e) {
      blocking.push(`${apiUrl} could not be reached: ${String(e).split("\n")[0]}`);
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
    + (blocking.length ? " Fix the blocking ones before queueing a build.\n" : " Safe to build.\n"),
);
process.exit(blocking.length);
