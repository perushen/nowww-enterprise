import assert from "node:assert/strict";
import test from "node:test";
import { collectPilotForeground, pilotActivityState, pilotFocusState } from "../scripts/pilot-foreground-diagnostics.mjs";

test("foreground and focused overlay are independently classified", () => {
  assert.equal(pilotActivityState("  topResumedActivity=ActivityRecord{abc u0 co.za.nowww.app.pilot/.MainActivity t44}"), "pilot");
  assert.equal(pilotActivityState("  mResumedActivity: ActivityRecord{abc u0 com.google.android.apps.nexuslauncher/.NexusLauncherActivity t6}"), "launcher");
  assert.equal(pilotFocusState(" mCurrentFocus=Window{ab u0 com.android.systemui/.Keyguard}"), "system_ui");
  assert.equal(pilotFocusState(" mCurrentFocus=Window{ab u0 com.android.launcher3/.Launcher}"), "launcher");
  assert.equal(pilotFocusState(" mCurrentFocus=Window{ab u0 co.za.nowww.app.pilot/co.za.nowww.app.pilot.MainActivity}"), "pilot");
});

test("opaque content, missing focus and unknown outputs are never returned verbatim", () => {
  assert.equal(pilotActivityState("mResumedActivity=null"), "none");
  assert.equal(pilotActivityState("mResumedActivity=null\ntopResumedActivity=ActivityRecord{ab u0 co.za.nowww.app.pilot/.MainActivity}"), "pilot");
  assert.equal(pilotActivityState("mResumedActivity=null\nmResumedActivity=ActivityRecord{ab u0 co.za.nowww.app.pilot/.MainActivity}"), "unavailable");
  assert.equal(pilotFocusState("mCurrentFocus=Window{ab u0 com.private.other/.PrivateClass}"), "other");
  assert.equal(pilotFocusState("mCurrentFocus=null"), "none");
  assert.equal(pilotFocusState("unrecognized private raw output"), "unavailable");
});

test("a healthy ADB can report a missing pilot process without guessing from an offline device", async () => {
  const probe = (offline: boolean) => async (args: string[]) => {
    if (args[1] === "pidof") throw Object.assign(new Error("private"), { code: 1, stdout: "", stderr: offline ? "device offline" : "" });
    if (args[2] === "activity") return "topResumedActivity=ActivityRecord{abc u0 com.android.launcher3/.Launcher t6}";
    return "mCurrentFocus=Window{ab u0 com.android.launcher3/.Launcher}";
  };
  assert.deepEqual(await collectPilotForeground(probe(false)), { activity: "launcher", focus: "launcher", process: "absent" });
  assert.deepEqual(await collectPilotForeground(probe(true)), { activity: "launcher", focus: "launcher", process: "unavailable" });
  assert.deepEqual(await collectPilotForeground(async () => "1234"), { activity: "unavailable", focus: "unavailable", process: "present" });
});
