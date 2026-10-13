// Existing APKs run their original assertions; fresh APKs run current source.
const existing = process.env.NOWWW_PILOT_REUSE_ARTIFACT === "true";
try {
  const runtime = await import(existing
    ? "../coverage/pilot-runtime-source/verify-pilot-emulator.mjs"
    : "../mobile/scripts/verify-pilot-emulator.mjs");
  await runtime.main();
} catch (error) {
  const failures = {
    "Expected anonymous screen did not render": "screen_not_rendered",
    "Native runtime error": "native_crash",
    "The installed app must render its selected background palette": "incorrect_palette",
    "Public sign-in bindings must be available": "missing_public_auth",
  };
  const message = error instanceof Error ? error.message : "";
  const reason = Object.entries(failures).find(([prefix]) => message.startsWith(prefix))?.[1] || "runtime_prerequisite_or_command";
  console.error(`::error title=Android pilot runtime::reason=${reason} source=${existing ? "archived_apk" : "current_apk"}; no raw logs or screen contents were exported`);
  process.exitCode = 1;
}
