import { subscribe, unsubscribe } from "node:diagnostics_channel";
import path from "node:path";

const signals = new Set(["SIGTERM", "SIGKILL", "SIGINT", "SIGHUP", "SIGABRT", "SIGSEGV", "SIGBUS", "SIGPIPE", "SIGQUIT", "SIGILL", "SIGFPE", "SIGTRAP", "SIGXCPU", "SIGXFSZ"]);
const captureLimit = 4096;

function commandName(args) {
  const starts = (...prefix) => prefix.every((value, index) => args[index] === value);
  if (starts("install")) return "install";
  if (starts("shell", "cmd", "uimode", "night")) return "ui_mode";
  if (starts("shell", "am", "force-stop")) return "force_stop";
  if (starts("logcat", "-c")) return "clear_logcat";
  if (starts("logcat")) return "read_logcat";
  if (starts("shell", "monkey")) return "launch_home";
  if (starts("shell", "uiautomator", "dump")) return "ui_dump";
  if (starts("shell", "cat")) return "ui_xml";
  if (starts("exec-out", "screencap")) return "screenshot";
  if (starts("shell", "am", "start")) return "open_link";
  if (starts("shell", "rm")) return "remove_ui_xml";
  if (starts("shell", "getprop", "ro.build.version.sdk")) return "sdk_level";
  return "adb_other";
}

function diagnosticReason(command, text) {
  if (command === "ui_dump" && /could not get idle state|couldn't get idle state/i.test(text)) return "ui_dump_idle_failure";
  if (/\bdevice offline\b/i.test(text)) return "device_offline";
  if (/\bdevice unauthorized\b|\bunauthorized device\b/i.test(text)) return "device_unauthorized";
  if (/no devices\/emulators found|device ['"][^\r\n]*['"] not found/i.test(text)) return "device_unavailable";
  if (/more than one device\/emulator/i.test(text)) return "device_ambiguous";
  return null;
}

/** Observe original async adb children without replacing execFile or promisify. */
export function observeAdbFailures(sdk) {
  const executable = path.join(sdk, "platform-tools", "adb");
  let firstFailure = null;
  let disposed = false;
  const cleanups = new Set();
  const record = (command, reason, code, signal) => {
    if (disposed || firstFailure) return;
    firstFailure = {
      command, reason,
      exitCode: Number.isInteger(code) && code >= -2147483648 && code <= 2147483647 ? code : null,
      signal: signals.has(signal) ? signal : null,
    };
  };
  const observe = ({ process: child }) => {
    // Node publishes during construction, before spawnfile/spawnargs exist.
    let command = null;
    let errorReason = null;
    let captured = [];
    let capturedBytes = 0;
    let attached = false;
    const identify = () => {
      if (child.spawnfile !== executable) return false;
      command = commandName(Array.isArray(child.spawnargs) ? child.spawnargs.slice(1) : []);
      return true;
    };
    const capture = (chunk) => {
      const remaining = captureLimit - capturedBytes;
      if (remaining <= 0) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk.subarray(0, remaining)
        : typeof chunk === "string" ? Buffer.from(chunk.slice(0, remaining), "utf8").subarray(0, remaining) : null;
      if (bytes) { captured.push(Buffer.from(bytes)); capturedBytes += bytes.length; }
    };
    const spawned = () => {
      if (!identify()) return;
      // Never collect logcat, screenshot or arbitrary-command output. XML is
      // also excluded: cat's stderr is diagnostic, but stdout is screen data.
      if (["read_logcat", "screenshot", "adb_other"].includes(command)) return;
      child.stderr?.on("data", capture);
      if (command === "ui_dump") child.stdout?.on("data", capture);
      attached = true;
    };
    const errored = (error) => {
      if (!identify()) return;
      errorReason = error.code === "ENOENT" ? "executable_missing"
        : error.code === "EACCES" || error.code === "EPERM" ? "executable_denied" : "command_error";
      // execFile rejects from its error handler before close on a spawn failure.
      // The wrapper's catch therefore needs this fixed classification now.
      record(command, errorReason, error.errno, null);
    };
    const cleanup = () => {
      child.removeListener("spawn", spawned);
      child.removeListener("error", errored);
      child.removeListener("close", closed);
      if (attached) { child.stdout?.removeListener("data", capture); child.stderr?.removeListener("data", capture); }
      captured = []; capturedBytes = 0;
      cleanups.delete(cleanup);
    };
    const closed = (code, signal) => {
      if (!disposed && identify()) {
        const textReason = diagnosticReason(command, Buffer.concat(captured, capturedBytes).toString("utf8"));
        const reason = errorReason || textReason || (signal ? child.killed ? "command_timeout_or_killed" : "command_signalled"
          : code !== 0 ? "command_nonzero" : null);
        if (reason) record(command, reason, code, signal);
      }
      cleanup();
    };
    cleanups.add(cleanup);
    child.once("spawn", spawned);
    child.once("error", errored);
    child.once("close", closed);
  };
  subscribe("child_process", observe);
  return {
    failure: () => firstFailure ? { ...firstFailure } : null,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      unsubscribe("child_process", observe);
      for (const cleanup of [...cleanups]) cleanup();
    },
  };
}
