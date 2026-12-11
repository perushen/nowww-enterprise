// Read-only snapshot on a synthetic emulator. Never return raw device output.
const packageId = "co.za.nowww.app.pilot";
const knownLaunchers = new Set(["com.google.android.apps.nexuslauncher", "com.android.launcher3", "com.android.launcher"]);

function classifyPackage(pkg) {
  if (pkg === packageId) return "pilot";
  if (knownLaunchers.has(pkg)) return "launcher";
  if (pkg === "com.android.systemui") return "system_ui";
  return "other";
}

export function pilotActivityState(output) {
  const top = /^[ \t]*topResumedActivity[ \t]*[:=][ \t]*(\S[^\r\n]*)/m.exec(output)?.[1];
  const resumed = [...output.matchAll(/^[ \t]*mResumedActivity[ \t]*[:=][ \t]*(\S[^\r\n]*)/gm)];
  const activity = top ?? (resumed.length === 1 ? resumed[0][1] : undefined);
  if (!activity) return "unavailable";
  if (activity.trim() === "null") return "none";
  const pkg = /\bu[0-9]+\s+([A-Za-z0-9_.]+)\//.exec(activity)?.[1];
  return pkg ? classifyPackage(pkg) : "unavailable";
}

export function pilotFocusState(output) {
  const window = /^[ \t]*mCurrentFocus[ \t]*=[ \t]*(\S[^\r\n]*)/m.exec(output)?.[1];
  if (!window) return "unavailable";
  if (window.trim() === "null") return "none";
  const pkg = /\bu[0-9]+\s+([A-Za-z0-9_.]+)/.exec(window)?.[1];
  if (!pkg) return "unavailable";
  // Some system dialogs have no component; report their recognized role only.
  return pkg.includes(".") ? classifyPackage(pkg) : "other";
}

export async function collectPilotForeground(probe) {
  const [activity, focus, process] = await Promise.allSettled([
    Promise.resolve().then(() => probe(["shell", "dumpsys", "activity", "activities"])),
    Promise.resolve().then(() => probe(["shell", "dumpsys", "window", "windows"])),
    Promise.resolve().then(() => probe(["shell", "pidof", packageId])),
  ]);
  let processState = "unavailable";
  if (process.status === "fulfilled" && /^[0-9]+(?:\s+[0-9]+)*$/.test(process.value.trim())) processState = "present";
  if (process.status === "rejected" && process.reason?.code === 1 &&
      !String(process.reason.stderr ?? "").trim() && !String(process.reason.stdout ?? "").trim()) processState = "absent";
  return {
    activity: activity.status === "fulfilled" ? pilotActivityState(activity.value) : "unavailable",
    focus: focus.status === "fulfilled" ? pilotFocusState(focus.value) : "unavailable",
    process: processState,
  };
}
