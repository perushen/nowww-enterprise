import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { logError } from "../lib/observability";

/**
 * POPIA: no PII in logs. A raw error object printed with console.error carries
 * whatever the error carries, and a Prisma error repeats the values it failed
 * on. Found in the security audit: ledger, payment, cancel, recovery, chat and
 * booking-event failures all printed the raw error.
 */
test("logError writes no email, phone number or raw object", () => {
  const lines: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { lines.push(args); };
  try {
    const err = Object.assign(new Error("Unique constraint failed: sipho@example.com +27821234567"), { code: "P2002" });
    logError("[test]", err, "booking_1");
  } finally {
    console.error = original;
  }
  const printed = lines[0];
  assert.ok(printed.every((part) => typeof part === "string"), "a raw object was printed");
  const text = printed.join(" ");
  assert.doesNotMatch(text, /sipho@example\.com|821234567/);
  assert.match(text, /\[test\] booking_1 Error P2002/);
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(entry) ? [path] : [];
  });
}

test("server code never prints a caught error object raw", () => {
  const root = new URL("..", import.meta.url).pathname;
  const offenders = [...sources(join(root, "app/api")), ...sources(join(root, "lib"))]
    .flatMap((file) => readFileSync(file, "utf8").split("\n").map((line, i) => ({ file, line, i })))
    .filter(({ line }) => /console\.error\("\[[^"]+\]"(?:,\s*[\w.]+)*,\s*(?:e|err|error)\)/.test(line))
    .map(({ file, i }) => `${file.replace(root, "")}:${i + 1}`);
  assert.deepEqual(offenders, []);
});
