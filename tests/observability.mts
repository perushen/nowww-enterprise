import assert from "node:assert/strict";
import test from "node:test";

/**
 * A log line is a disclosure.
 *
 * It goes to a third party's console, is searchable by anyone with dashboard
 * access, and is retained on their schedule. So these tests treat it the way the
 * projection tests treat an API response: the question is not whether the right
 * thing is present, it is whether the wrong thing is absent.
 */

const { scrubForLog, newRequestId, logEvent } = await import("../lib/observability.js");

/** Capture what a log call actually emitted, rather than trusting the shape. */
function captureLog(fn: () => void): string[] {
  const lines: string[] = [];
  const origLog = console.log;
  const origError = console.error;
  console.log = (...args: unknown[]) => void lines.push(String(args[0]));
  console.error = (...args: unknown[]) => void lines.push(String(args[0]));
  try {
    fn();
  } finally {
    console.log = origLog;
    console.error = origError;
  }
  return lines;
}

test("a phone number in an error message never reaches the line", () => {
  const [line] = captureLog(() =>
    logEvent("error", "request_failed", {
      requestId: "r1",
      reason: 'Unique constraint failed on the value "0821112222"',
    }),
  );
  assert.ok(line, "nothing was logged");
  assert.ok(!line.includes("0821112222"), `the number survived: ${line}`);
  assert.ok(line.includes("[number]"));
});

test("an email address in an error message never reaches the line", () => {
  const [line] = captureLog(() =>
    logEvent("warn", "request", { requestId: "r2", reason: "no account for thandi@example.co.za" }),
  );
  assert.ok(!line.includes("thandi@example.co.za"));
  assert.ok(line.includes("[email]"));
});

test("a provider secret in an error message never reaches the line", () => {
  const [line] = captureLog(() =>
    logEvent("error", "request_failed", {
      requestId: "r3",
      reason: "auth failed for sk_live_abcdef0123456789 while charging",
    }),
  );
  assert.ok(!line.includes("sk_live_abcdef0123456789"), `the key survived: ${line}`);
  assert.ok(line.includes("[secret]"));
});

test("a signed token in an error message never reaches the line", () => {
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMiJ9.QWxsWW91ckJhc2U";
  const [line] = captureLog(() => logEvent("error", "request_failed", { requestId: "r4", reason: `rejected ${jwt}` }));
  assert.ok(!line.includes(jwt), `the token survived: ${line}`);
});

test("every line is a single line of JSON, so a console can group it", () => {
  const [line] = captureLog(() =>
    logEvent("info", "request", { requestId: "r5", route: "/api/x", reason: "multi\nline\nreason" }),
  );
  assert.equal(line.split("\n").length, 1, "a log line broke into several");
  const parsed = JSON.parse(line) as Record<string, unknown>;
  assert.equal(parsed.event, "request");
  assert.equal(parsed.requestId, "r5");
});

test("errors go to the error stream and everything else does not", () => {
  const stream: string[] = [];
  const origLog = console.log;
  const origError = console.error;
  console.log = () => void stream.push("out");
  console.error = () => void stream.push("err");
  try {
    logEvent("info", "a", { requestId: "r" });
    logEvent("warn", "b", { requestId: "r" });
    logEvent("error", "c", { requestId: "r" });
  } finally {
    console.log = origLog;
    console.error = origError;
  }
  assert.deepEqual(stream, ["out", "out", "err"]);
});

test("a reason is truncated rather than allowed to flood the console", () => {
  const [line] = captureLog(() => logEvent("info", "request", { requestId: "r6", reason: "x".repeat(5000) }));
  assert.ok(line.length < 1000, `a single line was ${line.length} characters`);
});

test("an inbound request id is only honoured when it cannot itself be a payload", () => {
  assert.equal(newRequestId("abcd1234efgh"), "abcd1234efgh");
  // Too short to be meaningful, and short values collide.
  assert.notEqual(newRequestId("short"), "short");
  // The dangerous shapes: log forging by newline, and HTML into an error page.
  assert.notEqual(newRequestId("aaaaaaaa\nlevel=error"), "aaaaaaaa\nlevel=error");
  assert.notEqual(newRequestId("<script>alert(1)</script>"), "<script>alert(1)</script>");
  assert.notEqual(newRequestId("x".repeat(200)), "x".repeat(200));
  assert.match(newRequestId(null), /^[0-9a-f-]{36}$/);
});

test("scrubbing leaves an ordinary message alone", () => {
  assert.equal(scrubForLog("merchant declined the order"), "merchant declined the order");
});

test("an identifier that looks like a long digit run is still not a phone number", () => {
  // A booking id is a cuid, not digits, so it survives — this is the case that
  // makes the logs useful rather than uniformly redacted.
  const id = "cmua4gega0000l442ak7ioc0n";
  const [line] = captureLog(() => logEvent("info", "request", { requestId: "r7", bookingId: id }));
  assert.ok(line.includes(id), "a booking id was redacted, which makes the log useless");
});

test("a request id survives intact even when it is all digits and hyphens", () => {
  // A uuid is indistinguishable from a phone number to a pattern. Scrubbing
  // every string replaced ids like this one with "[number]", which destroyed
  // the correlation the line exists to carry. Found by running the suite five
  // times rather than once; it failed twice.
  const id = "12345678-1234-4567-8901-234567890123";
  const [line] = captureLog(() => logEvent("info", "request", { requestId: id, bookingId: "9876543210987654" }));
  const parsed = JSON.parse(line!) as { requestId: string; bookingId: string };
  assert.equal(parsed.requestId, id, "the request id was redacted");
  assert.equal(parsed.bookingId, "9876543210987654", "an identifier was redacted");
});

test("but free text is still scrubbed, so the fix did not open the hole back up", () => {
  const [line] = captureLog(() =>
    logEvent("error", "request_failed", { requestId: "r8", reason: "charge failed for 0821112222" }),
  );
  assert.ok(!line!.includes("0821112222"));
});
