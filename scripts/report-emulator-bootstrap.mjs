// Emulator-process startup diagnostics only, never app logcat or UI contents.
import { readFile } from "node:fs/promises";
import path from "node:path";
try {
  const log = await readFile(path.join(process.env.RUNNER_TEMP, "nowww-emulator-boot.log"), "utf8");
  const failures = log.split(/\r?\n/).filter(line => /ERROR|PANIC|FATAL|cannot|could not|failed/i.test(line)).slice(-4);
  console.log(`::notice title=Android emulator bootstrap::logPresent=true failureLines=${failures.length}`);
  for (const line of failures) {
    const safe = line.replace(/https?:\/\/\S+/gi, "[URL]").replace(/\/[\w./-]+/g, "[path]")
      .replace(/[A-Za-z0-9_-]{25,}/g, "[value]").slice(0, 200).replace(/%/g, "%25");
    console.log(`::notice title=Android emulator bootstrap::${safe}`);
  }
} catch {
  console.log("::notice title=Android emulator bootstrap::logPresent=false");
}
