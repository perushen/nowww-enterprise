import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Report a fixed authentication reason, never an arbitrary response or a
// fingerprint. Do not serialize body/error/hint fields into Actions logs.
export function authReason(raw) {
  try {
    const reason = JSON.parse(raw)?.cronAuth?.reason;
    return ["no_secret_configured", "no_header", "not_bearer", "token_mismatch"].includes(reason)
      ? reason : "unrecognized_response";
  } catch { return "unrecognized_response"; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const raw = readFileSync(process.argv[2], "utf8");
    console.log(`::notice title=Scheduler authentication::${authReason(raw)}`);
  } catch {
    console.log("::notice title=Scheduler authentication::unrecognized_response");
  }
}
