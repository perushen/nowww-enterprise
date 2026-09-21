import assert from "node:assert/strict";
import test from "node:test";

/**
 * Validation is only worth having if it refuses things.
 *
 * So these tests are mostly about what is rejected, and specifically about the
 * inputs a careless client or a hostile one actually sends: a body that is not
 * an object at all, a float where cents belong, an extra field nobody asked
 * for, and a `__proto__` key.
 */

const v = await import("../lib/validate.js");

function body(json: unknown): Request {
  return new Request("https://x/api/thing", {
    method: "POST",
    body: typeof json === "string" ? json : JSON.stringify(json),
    headers: { "content-type": "application/json" },
  });
}

async function rejects(req: Request, match: RegExp) {
  await assert.rejects(() => v.readJsonObject(req), (err: Error) => {
    assert.equal(err.name, "ValidationError");
    assert.match(err.message, match);
    return true;
  });
}

test("a body that is not a JSON object is refused, not reached into", async () => {
  // Each of these currently reaches a route and becomes either undefined
  // fields or a 500. `null` is the sharp one: `null.amountCents` throws.
  await rejects(body("null"), /JSON object/);
  await rejects(body("[1,2,3]"), /JSON object/);
  await rejects(body('"a string"'), /JSON object/);
  await rejects(body("42"), /JSON object/);
  await rejects(body("true"), /JSON object/);
});

test("a body that is not JSON at all is a client error, not a crash", async () => {
  await rejects(body("{not json"), /valid JSON/);
  await rejects(body(""), /valid JSON/);
});

test("a prototype-polluting key is refused at the door", async () => {
  await rejects(body(JSON.parse('{"__proto__":{"admin":true}}')), /not allowed/);
  await rejects(body({ constructor: "x" }), /not allowed/);
  await rejects(body({ prototype: "x" }), /not allowed/);
});

test("the parsed body cannot reach Object.prototype", async () => {
  const parsed = await v.readJsonObject(body({ a: 1 }));
  assert.equal(Object.getPrototypeOf(parsed), null);
  // The point of the null prototype: a missing key is missing, not inherited.
  assert.equal((parsed as Record<string, unknown>).toString, undefined);
});

test("an unexpected field is an error, not silently dropped", () => {
  assert.throws(
    () => v.only({ amountCents: 100, isAdmin: true }, ["amountCents"]),
    /Unexpected field: isAdmin/,
  );
  // And the legitimate shape passes.
  assert.doesNotThrow(() => v.only({ amountCents: 100 }, ["amountCents", "note"]));
});

test("money is whole cents or it is refused, never rounded", () => {
  assert.equal(v.requireCents({ amountCents: 1999 }, "amountCents"), 1999);
  // A float is a caller bug. Rounding it silently is how a cent goes missing.
  assert.throws(() => v.requireCents({ amountCents: 19.99 }, "amountCents"), /whole number of cents/);
  assert.throws(() => v.requireCents({ amountCents: "1999" }, "amountCents"), /must be an amount/);
  assert.throws(() => v.requireCents({ amountCents: NaN }, "amountCents"), /must be an amount/);
  assert.throws(() => v.requireCents({ amountCents: Infinity }, "amountCents"), /must be an amount/);
  assert.throws(() => v.requireCents({ amountCents: -1 }, "amountCents"), /at least/);
  assert.throws(() => v.requireCents({ amountCents: 999_999_999 }, "amountCents"), /at most/);
});

test("a string is trimmed, bounded, and free of control characters", () => {
  assert.equal(v.requireString({ name: "  Thandi  " }, "name"), "Thandi");
  assert.throws(() => v.requireString({ name: "" }, "name"), /at least/);
  assert.throws(() => v.requireString({ name: "x".repeat(2000) }, "name"), /at most/);
  assert.throws(() => v.requireString({ name: "a\u0000b" }, "name"), /not allowed/);
  // A newline injected into a value that may later reach a log line.
  assert.throws(() => v.requireString({ name: "a\u001bb" }, "name"), /not allowed/);
  assert.throws(() => v.requireString({ name: 42 }, "name"), /is required/);
});

test("an identifier is bounded and cannot carry a query or a path", () => {
  assert.equal(v.requireId({ bookingId: "cmua4gega0000l442ak7ioc0n" }, "bookingId"), "cmua4gega0000l442ak7ioc0n");
  assert.throws(() => v.requireId({ bookingId: "abc; drop table" }, "bookingId"), /not a valid reference/);
  assert.throws(() => v.requireId({ bookingId: "../../etc/passwd" }, "bookingId"), /not a valid reference/);
  assert.throws(() => v.requireId({ bookingId: "x".repeat(200) }, "bookingId"), /not a valid reference/);
  assert.throws(() => v.requireId({ bookingId: "" }, "bookingId"), /not a valid reference/);
});

test("an enum accepts only what is listed", () => {
  assert.equal(v.requireOneOf({ provider: "stripe" }, "provider", ["stripe", "paystack"] as const), "stripe");
  assert.throws(
    () => v.requireOneOf({ provider: "demo" }, "provider", ["stripe", "paystack"] as const),
    /must be one of: stripe, paystack/,
  );
  assert.throws(() => v.requireOneOf({ provider: 1 }, "provider", ["stripe"] as const), /must be one of/);
});

test("a coordinate must be on Earth, and a missing sensor reading is refused", () => {
  assert.deepEqual(v.requireLatLng({ pickup: { lat: -26.2, lng: 28.04 } }, "pickup"), { lat: -26.2, lng: 28.04 });
  assert.throws(() => v.requireLatLng({ pickup: { lat: 91, lng: 0 } }, "pickup"), /latitude/);
  assert.throws(() => v.requireLatLng({ pickup: { lat: 0, lng: 181 } }, "pickup"), /longitude/);
  assert.throws(() => v.requireLatLng({ pickup: { lat: NaN, lng: 0 } }, "pickup"), /latitude/);
  assert.throws(() => v.requireLatLng({ pickup: null }, "pickup"), /is required/);
  assert.throws(() => v.requireLatLng({ pickup: [1, 2] }, "pickup"), /is required/);
});

test("optional means absent, not empty", () => {
  assert.equal(v.optionalString({}, "note"), undefined);
  assert.equal(v.optionalString({ note: null }, "note"), undefined);
  assert.equal(v.optionalString({ note: " hi " }, "note"), "hi");
  assert.equal(v.optionalId({}, "vendorId"), undefined);
  assert.equal(v.optionalOneOf({}, "provider", ["stripe"] as const), undefined);
});

test("a validation failure carries a 400, so a route cannot turn it into a 500", () => {
  try {
    v.requireCents({ amountCents: 1.5 }, "amountCents");
    assert.fail("expected a rejection");
  } catch (err) {
    assert.equal((err as { status?: number }).status, 400);
  }
});

test("a boolean is a boolean, not a truthy string", () => {
  assert.equal(v.requireBool({ agreed: true }, "agreed"), true);
  assert.throws(() => v.requireBool({ agreed: "true" }, "agreed"), /true or false/);
  assert.throws(() => v.requireBool({ agreed: 1 }, "agreed"), /true or false/);
});
