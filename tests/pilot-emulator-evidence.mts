import assert from "node:assert/strict";
import test from "node:test";
import { screenReady, palettePixels, nativeCrash, readWindow, screenObservation, verifyRidePickupAction } from "../mobile/scripts/verify-pilot-emulator.mjs";
import { authReason } from "../scripts/report-scheduler-response.mjs";

const pilot = "co.za.nowww.app.pilot";
const hierarchy = (...nodes: string[]) => '<hierarchy rotation="0">' + nodes.join("") + "</hierarchy>";
const node = (label: string, target = pilot) => '<node text="" content-desc="' + label + '" package="' + target + '" />';

test("native launch evidence requires visible nodes rather than a process or hidden string", () => {
  assert.equal(screenReady(hierarchy(node("Meet Noah"), node("Explore")), ["Meet Noah", "Explore"]), true);
  assert.equal(screenReady(hierarchy(node("Home, tab, 1 of 5")), ["Home"]), true);
  assert.equal(screenReady(hierarchy(node("Meet Noah"), "Explore"), ["Meet Noah", "Explore"]), false);
  assert.equal(screenReady(hierarchy(node("Explore")), ["Meet Noah", "Explore"]), false);
});

test("emulator evidence distinguishes the installed app's two background palettes", () => {
  const image = Buffer.from([246, 247, 249, 16, 20, 24, 255, 255, 255]);
  assert.equal(palettePixels(image, 3, "light"), 1);
  assert.equal(palettePixels(image, 3, "dark"), 1);
  assert.equal(palettePixels(Buffer.alloc(900, 255), 3, "dark"), 0);
  assert.throws(() => palettePixels(image, 3, "unknown"));
});

test("native errors cannot count as successful launch evidence", () => {
  for (const failure of ["FATAL EXCEPTION: main", "com.facebook.react.common.JavascriptException", "ReactNativeJS: TypeError: missing module"]) assert.equal(nativeCrash(failure), true);
  assert.equal(nativeCrash("ActivityTaskManager: Displayed app/MainActivity"), false);
});

test("scheduler authentication evidence reveals only its fixed enum", () => {
  for (const reason of ["no_secret_configured", "no_header", "not_bearer", "token_mismatch"]) {
    assert.equal(authReason(JSON.stringify({ cronAuth: { reason, hint: "private", expected: { fingerprint: "private" } }, error: "private" })), reason);
  }
  for (const raw of ['{"cronAuth":{"reason":"private"}}', "private", "null", '{}']) assert.equal(authReason(raw), "unrecognized_response");
});

test("window capture waits for a fresh hierarchy and propagates device errors", async () => {
  const commands: string[] = [];
  const capture = async (args: string[]) => {
    commands.push(args[1]);
    if (args[1] === "cat") throw Object.assign(new Error("adb"), { stdout: "No such file or directory" });
    return "";
  };
  assert.equal(await readWindow(capture), "");
  assert.deepEqual(commands, ["rm", "uiautomator", "cat"]);
  await assert.rejects(readWindow(async (args: string[]) => {
    if (args[1] === "uiautomator") throw Object.assign(new Error("device offline"), { stderr: "device offline" });
    return "";
  }), /device offline/);
});

test("missing or truncated UIAutomator snapshots cannot pass", () => {
  for (const xml of ["", "ERROR: null root node", '<hierarchy>' + node("Home")]) {
    assert.deepEqual(screenObservation(xml, ["Home"]), { state: "hierarchy_unavailable", matched: 0, required: 1 });
    assert.equal(screenReady(xml, ["Home"]), false);
  }
});

test("system or launcher labels cannot satisfy pilot app assertions", () => {
  const launcher = node("Home", "com.android.launcher3");
  assert.deepEqual(screenObservation(hierarchy(launcher), ["Home"]), { state: "pilot_package_absent", matched: 0, required: 1 });
  assert.deepEqual(screenObservation(hierarchy(launcher, node("Explore, tab, 2 of 5")), ["Home", "Explore"]), {
    state: "pilot_labels_missing", matched: 1, required: 2,
  });
});

test("current pilot nodes must include every expected label and can use Android tab descriptions", () => {
  const xml = hierarchy(node("Home, tab, 1 of 5"), node("Explore"), node("Meet Noah"), node("Pick up &amp; go"));
  assert.equal(screenReady(xml, ["Home", "Explore", "Meet Noah", "Pick up & go"]), true);
  assert.equal(screenReady(xml, ["Home", "Explore", "Meet No"]), false);
});

test("transient UIAutomator errors cannot reuse or read an old snapshot", async () => {
  for (const status of ["ERROR: could not get idle state", "ERROR: couldn't get idle state", "ERROR: null root node"]) {
    const seen: string[] = [];
    assert.equal(await readWindow(async (args: string[]) => {
      seen.push(args[1]);
      return args[1] === "uiautomator" ? status : "";
    }), "");
    assert.deepEqual(seen, ["rm", "uiautomator"]);
  }
});


test("ride pickup action requires a newly revealed pilot node on a compact screen", async () => {
  const top = hierarchy(node("Pickup"), node("Dropoff"), node("Choose a ride"));
  const expected = ["Pickup", "Dropoff", "Choose a ride", "Find pickup"];
  assert.equal(screenObservation(top, expected).matched, 3);
  const calls: string[][] = [];
  await verifyRidePickupAction(top, { width: 1080, height: 1920 }, async (args: string[]) => {
    calls.push(args);
    return args[1] === "cat" ? hierarchy(node("Find pickup")) : "";
  }, async () => assert.fail("the fresh post-scroll snapshot should satisfy the CTA"));
  assert.deepEqual(calls[0], ["shell", "input", "swipe", "540", "1478", "540", "595", "350"]);
  assert.deepEqual(calls.slice(1).map(args => args[1]), ["rm", "uiautomator", "cat"]);
});

test("ride capture does not scroll if the manual action is already visible", async () => {
  await verifyRidePickupAction(hierarchy(node("Find pickup")), { width: 1080, height: 1920 },
    async () => assert.fail("unexpected gesture"), async () => assert.fail("unexpected second assertion"));
});

test("ride capture fails closed when two scrolls never expose the pilot action", async () => {
  let gestures = 0;
  await assert.rejects(verifyRidePickupAction(hierarchy(node("Pickup")), { width: 1080, height: 1920 },
    async (args: string[]) => {
      if (args[1] === "input") gestures++;
      return args[1] === "cat" ? hierarchy(node("Find pickup", "com.android.launcher3")) : "";
    }, async (required: string[]) => {
      assert.deepEqual(required, ["Find pickup"]);
      throw new Error("Expected anonymous screen did not render");
    }), /Expected anonymous screen did not render/);
  assert.equal(gestures, 2);
});
