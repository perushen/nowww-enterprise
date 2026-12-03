import assert from "node:assert/strict";
import test from "node:test";
import { lookupBusinessNumber, publicWhatsAppNumber } from "../lib/messaging/whatsapp-business-number";

test("the operator's configured public contact works without calling Meta", async (t) => {
  t.mock.method(globalThis, "fetch", () => { throw Error("Unexpected provider lookup"); });
  const original = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER;
  try {
    process.env.NEXT_PUBLIC_WHATSAPP_NUMBER = "+27 (82) 555-0101";
    assert.equal(await publicWhatsAppNumber(), "27825550101");
    process.env.NEXT_PUBLIC_WHATSAPP_NUMBER = "wrong-27825550101";
    assert.equal(await publicWhatsAppNumber(), null);
  } finally {
    if (original === undefined) delete process.env.NEXT_PUBLIC_WHATSAPP_NUMBER;
    else process.env.NEXT_PUBLIC_WHATSAPP_NUMBER = original;
  }
});

test("only a matching provider asset with a valid display number yields a chat destination", async (t) => {
  const original = process.env.WHATSAPP_ACCESS_TOKEN;
  process.env.WHATSAPP_ACCESS_TOKEN = "fixture-token";
  const id = "1234567";
  let payload: unknown = { id, display_phone_number: "+27 82 555 0101" };
  let status = 200;
  const fake = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://graph.facebook.com/v21.0/1234567?fields=id,display_phone_number");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-token");
    assert.equal(init.redirect, "error");
    return Response.json(payload, { status });
  });
  try {
    assert.equal(await lookupBusinessNumber(id, "v21.0"), "27825550101");
    payload = { id: "7654321", display_phone_number: "+27 82 555 0101" };
    assert.equal(await lookupBusinessNumber(id, "v21.0"), null);
    payload = { id, display_phone_number: "" };
    assert.equal(await lookupBusinessNumber(id, "v21.0"), null);
    status = 403;
    payload = { error: { code: 190, message: "private provider response" } };
    assert.equal(await lookupBusinessNumber(id, "v21.0"), null);
    assert.equal(await lookupBusinessNumber("invalid", "v21.0"), null);
    assert.equal(fake.mock.callCount(), 4);
  } finally {
    if (original === undefined) delete process.env.WHATSAPP_ACCESS_TOKEN;
    else process.env.WHATSAPP_ACCESS_TOKEN = original;
  }
});
