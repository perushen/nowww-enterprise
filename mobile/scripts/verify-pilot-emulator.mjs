// Anonymous native runtime verification. No accounts, OTPs or production writes.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";

const execute = promisify(execFile);
const packageId = "co.za.nowww.app.pilot";
const palettes = { light: [246, 247, 249], dark: [16, 20, 24] };
let stage = "inputs";
let failedScreen = null;
const uiDump = "/data/local/tmp/nowww-pilot-window.xml";

export function runtimePhase() {
  return stage;
}

export function runtimeScreenFailure() {
  return failedScreen && { ...failedScreen };
}

// UIAutomator can exit successfully before producing a window hierarchy on a
// cold emulator. Remove the prior snapshot so it cannot satisfy a new screen.
export async function readWindow(command) {
  await command(["shell", "rm", "-f", uiDump]);
  try {
    const status = await command(["shell", "uiautomator", "dump", uiDump]);
    if (/could(?: not|n't) get idle state|null root node/i.test(status)) return "";
    return await command(["shell", "cat", uiDump]);
  } catch (error) {
    const diagnostic = [error.stdout, error.stderr].join(" ");
    if (/no such file or directory|could(?: not|n't) get idle state|null root node/i.test(diagnostic)) return "";
    throw error;
  }
}

// UIAutomator emits flat, double-quoted attributes on each node. Keep the
// package check on each node so a system overlay cannot satisfy app assertions.
export function screenObservation(xml, required) {
  if (!/<hierarchy\b[^>]*>[\s\S]*<\/hierarchy>\s*$/.test(xml)) {
    return { state: "hierarchy_unavailable", matched: 0, required: required.length };
  }
  const appLabels = [];
  let appNodes = 0;
  for (const [node] of xml.matchAll(/<node\b[^>]*>/g)) {
    const attributes = new Map([...node.matchAll(/\s([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]));
    if (attributes.get("package") !== packageId) continue;
    appNodes++;
    for (const field of ["text", "content-desc"]) {
      const raw = attributes.get(field);
      if (raw) appLabels.push(raw.replace(/&(amp|apos|quot|lt|gt);/g, (_, entity) => ({
        amp: "&", apos: "'", quot: '"', lt: "<", gt: ">",
      })[entity]));
    }
  }
  if (!appNodes) return { state: "pilot_package_absent", matched: 0, required: required.length };
  // React Navigation adds the tab role/position to an accessibility label.
  const matched = required.filter(text =>
    appLabels.some(label => label === text || label.startsWith(text + ", tab"))
  ).length;
  return { state: matched === required.length ? "ready" : "pilot_labels_missing", matched, required: required.length };
}

export function screenReady(xml, required) {
  return screenObservation(xml, required).state === "ready";
}

// UIAutomator only describes nodes exposed in its current viewport. On the
// compact pilot phone the ride products can push the manual action below it.
export async function verifyRidePickupAction(initialXml, { width, height }, command, waitFor) {
  const required = ["Find pickup"];
  if (screenReady(initialXml, required)) return;
  assert.ok(Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 100 && height > 100,
    "Expected usable emulator dimensions from the verified screenshot");
  const x = String(Math.round(width * .5));
  const fromY = String(Math.round(height * .77));
  const toY = String(Math.round(height * .31));
  // The action is inspected, never pressed: this remains a signed-out smoke.
  for (let attempt = 0; attempt < 2; attempt++) {
    await command(["shell", "input", "swipe", x, fromY, x, toY, "350"]);
    if (screenReady(await readWindow(command), required)) return;
  }
  // Preserve the strict package-scoped assertion and phase diagnostics.
  await waitFor(required);
}

export function palettePixels(data, channels, scheme) {
  assert.ok(Object.hasOwn(palettes, scheme), "Unknown theme");
  const expected = palettes[scheme];
  let matching = 0;
  for (let i = 0; i < data.length; i += channels) {
    if (expected.every((value, channel) => Math.abs(data[i + channel] - value) <= 3)) matching++;
  }
  return matching;
}

export function nativeCrash(log) {
  return /FATAL EXCEPTION|JavascriptException|ReactNativeJS[^\n]*(?:TypeError:|ReferenceError:|Error:)/.test(log);
}

export async function main() {
  const output = process.env.NOWWW_PILOT_ARTIFACT_DIR;
  assert.ok(output, "Bind the verified APK artifact directory");
  const evidencePath = path.join(output, "build-evidence.json");
  const evidence = JSON.parse(await readFile(evidencePath, "utf8"));
  assert.equal(evidence.packageId, packageId);
  assert.equal(evidence.signed, true);
  assert.ok(evidence.architectures.split(",").includes("x86_64"), "Use an emulator-compatible APK");
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  assert.ok(sdk, "Bind the installed Android SDK");
  const adb = path.join(sdk, "platform-tools", "adb");
  async function command(args, binary = false) {
    const { stdout } = await execute(adb, args, {
      encoding: binary ? "buffer" : "utf8", timeout: 30000, maxBuffer: 12 * 1024 * 1024,
    });
    return stdout;
  }
  async function waitFor(required) {
    const deadline = Date.now() + 120000;
    let bestObservation = { state: "hierarchy_unavailable", matched: 0, required: required.length };
    const rank = { hierarchy_unavailable: 0, pilot_package_absent: 1, pilot_labels_missing: 2 };
    failedScreen = null;
    do {
      const xml = await readWindow(command);
      const observation = screenObservation(xml, required);
      if (observation.state === "ready") return xml;
      if (rank[observation.state] > rank[bestObservation.state] || observation.matched > bestObservation.matched) {
        bestObservation = observation;
      }
      assert.equal(nativeCrash(await command(["logcat", "-d", "-s", "AndroidRuntime:E", "ReactNativeJS:E"])), false, "Native runtime error");
      await new Promise(resolve => setTimeout(resolve, 2000));
    } while (Date.now() < deadline);
    failedScreen = bestObservation;
    throw new Error("Expected anonymous screen did not render");
  }
  await command(["install", "-r", path.join(output, "nowww-pilot.apk")]);
  const snapshots = path.join(output, "anonymous-emulator");
  await mkdir(snapshots, { recursive: true });
  const { default: sharp } = await import("sharp");
  const observations = [];
  for (const scheme of ["light", "dark"]) {
    stage = `home_${scheme}`;
    await command(["shell", "cmd", "uimode", "night", scheme === "dark" ? "yes" : "no"]);
    // Styles read the OS scheme at startup. Reopen from a stopped process.
    await command(["shell", "am", "force-stop", packageId]);
    await command(["logcat", "-c"]);
    await command(["shell", "monkey", "-p", packageId, "-c", "android.intent.category.LAUNCHER", "1"]);
    await waitFor(["Home", "Explore", "Meet Noah"]);
    const screenshot = await command(["exec-out", "screencap", "-p"], true);
    const { data, info } = await sharp(screenshot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const matching = palettePixels(data, info.channels, scheme);
    assert.ok(matching > 500, "The installed app must render its selected background palette");
    await writeFile(path.join(snapshots, `home-${scheme}.png`), screenshot);
    const routes = [
      ["account", ["Sign in", "Email", "Password"]],
      ["merchant", ["Sign in to see your shop"]],
      ["driver", ["General sign in"]],
      ["ride", ["Pickup", "Dropoff", "Choose a ride"]],
    ];
    for (const [route, labels] of routes) {
      stage = `${route}_${scheme}`;
      await command(["shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", `nowww-pilot://${route}`, packageId]);
      const xml = await waitFor(labels);
      assert.equal(xml.includes("This build has no Supabase keys"), false, "Public sign-in bindings must be available");
      if (route === "ride") {
        stage = `ride_pickup_action_${scheme}`;
        await verifyRidePickupAction(xml, info, command, waitFor);
      }
    }
    // A deliberately nonexistent reference, with no session or fixture write:
    // the native screen must demand authorization before looking up the order.
    const trackingGuard = ["Sign in with the account that placed this order to follow it.", "Sign in"];
    stage = `tracking_link_warm_${scheme}`;
    await command(["shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "nowww-pilot://track/synthetic-emulator-reference", packageId]);
    await waitFor(trackingGuard);
    stage = `tracking_link_cold_${scheme}`;
    await command(["shell", "am", "force-stop", packageId]);
    await command(["shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "nowww-pilot://track/synthetic-emulator-reference", packageId]);
    await waitFor(trackingGuard);
    assert.equal(nativeCrash(await command(["logcat", "-d", "-s", "AndroidRuntime:E", "ReactNativeJS:E"])), false, "Native runtime error");
    observations.push({ scheme, palettePixels: matching, homeRendered: true, anonymousRoutes: routes.map(([route]) => route), trackingLinkGuards: ["warm", "cold"] });
  }
  await command(["shell", "rm", "-f", uiDump]);
  await command(["shell", "am", "force-stop", packageId]);
  await writeFile(evidencePath, JSON.stringify({ ...evidence, emulatorVerified: true, emulatorApiLevel: 36, anonymousRuntime: observations }, null, 2));
  console.log("::notice title=Android pilot runtime::APK installed and launched; light/dark palettes and anonymous account/merchant/driver/ride screens verified. Handset, signed-in journeys and native push remain unverified.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    // Do not emit raw adb/logcat output, credential bindings or screen contents.
    console.error(`::error title=Android pilot runtime::stage=${stage} failed. No authenticated device journey was claimed.`);
    process.exitCode = 1;
  });
}
