import assert from "node:assert/strict";
import test from "node:test";
import { assertTransportRecoveryOrigin, readTransportRecoveryBody, transportRecoveryId, transportRecoveryReason, TransportRecoveryError } from "../lib/transport-recovery";

test("recovery references reject aliases, path traversal and unbounded input", () => {
  assert.equal(transportRecoveryId("AbC-123"), "AbC-123");
  for (const value of [undefined, null, 12, "", "../owner", "quote_id", " quote", "quote ", "é", "x".repeat(101)]) {
    assert.throws(() => transportRecoveryId(value), error => error instanceof TransportRecoveryError && error.status === 400);
  }
});

test("operator reasons count Unicode characters, normalize outer whitespace and reject control characters", () => {
  assert.equal(transportRecoveryReason("  Checked original request  "), "Checked original request");
  assert.equal(transportRecoveryReason("😀".repeat(1000)).length, 2000);
  for (const value of [undefined, "Too short", "x".repeat(1001), "😀".repeat(1001), "Reason with\nnewline", "Reason with\u0000control"]) {
    assert.throws(() => transportRecoveryReason(value), TransportRecoveryError);
  }
});

const write = (headers: Record<string, string> = {}) => new Request("https://nowww.invalid/api/transport/recovery", {
  method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ quoteId: "original" }),
});
test("browser recovery writes require same origin, including when a bearer header is present", () => {
  assert.doesNotThrow(() => assertTransportRecoveryOrigin(write({ origin: "https://nowww.invalid" })));
  for (const headers of [{}, { origin: "https://evil.invalid" }, { origin: "https://evil.invalid", authorization: "Bearer token" }, { origin: "https://nowww.invalid", "sec-fetch-site": "cross-site" }, { origin: "https://nowww.invalid", "content-type": "text/plain" }] as Array<Record<string, string>>) {
    assert.throws(() => assertTransportRecoveryOrigin(write(headers)), error => error instanceof TransportRecoveryError && error.status === 403);
  }
});
test("origin-less native JSON is allowed only with bearer transport; identity verification remains the route's responsibility", () => {
  assert.doesNotThrow(() => assertTransportRecoveryOrigin(write({ authorization: "Bearer opaque-native-token" })));
  for (const headers of [{ authorization: "Bearer " }, { authorization: "Bearer token", "sec-fetch-site": "cross-site" }, { authorization: "Bearer token", "content-type": "text/plain" }] as Array<Record<string, string>>) {
    assert.throws(() => assertTransportRecoveryOrigin(write(headers)), TransportRecoveryError);
  }
});
test("recovery JSON is byte-bounded even when content length is absent or misleading", async () => {
  assert.deepEqual(await readTransportRecoveryBody(write()), { quoteId: "original" });
  for (const headers of [{}, { "content-length": "1" }] as Array<Record<string, string>>) {
    const req = new Request("https://nowww.invalid", { method: "POST", headers, body: JSON.stringify({ reason: "😀".repeat(3000) }) });
    await assert.rejects(readTransportRecoveryBody(req), error => error instanceof TransportRecoveryError && error.status === 413);
  }
  await assert.rejects(readTransportRecoveryBody(write({ "content-length": "8193" })), error => error instanceof TransportRecoveryError && error.status === 413);
});
test("non-object, malformed and absent recovery JSON cannot reach mutation parsing", async () => {
  for (const body of ["null", "[]", "true", '"quote"', "{", ""]) {
    await assert.rejects(readTransportRecoveryBody(new Request("https://nowww.invalid", { method: "POST", body })), error => error instanceof TransportRecoveryError && error.status === 400);
  }
  await assert.rejects(readTransportRecoveryBody(new Request("https://nowww.invalid", { method: "POST" })), TransportRecoveryError);
});
