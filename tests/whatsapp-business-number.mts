import assert from "node:assert/strict";
import test from "node:test";
import { lookupBusinessNumber, publicWhatsAppNumber } from "../lib/messaging/whatsapp-business-number";

test("a configured public number alone cannot establish registration", async () => {
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const configured = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER;
  try {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    process.env.NEXT_PUBLIC_WHATSAPP_NUMBER = "+27 (82) 555-0101";
    assert.equal(await publicWhatsAppNumber(), null);
  } finally {
    if (phoneId === undefined) delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    else process.env.WHATSAPP_PHONE_NUMBER_ID = phoneId;
    if (configured === undefined) delete process.env.NEXT_PUBLIC_WHATSAPP_NUMBER;
    else process.env.NEXT_PUBLIC_WHATSAPP_NUMBER = configured;
  }
});

test("only a matching provider asset with a valid display number yields a chat destination", async (t) => {
  const original = process.env.WHATSAPP_ACCESS_TOKEN;
  process.env.WHATSAPP_ACCESS_TOKEN = "fixture-token";
  const id = "1234567";
  const connected = { id, display_phone_number: "+27 82 555 0101", status: "CONNECTED", account_mode: "LIVE" };
  let payload: unknown = connected;
  let status = 200;
  const fake = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://graph.facebook.com/v21.0/1234567?fields=id,display_phone_number,status,account_mode");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-token");
    assert.equal(init.redirect, "error");
    return Response.json(payload, { status });
  });
  try {
    assert.equal(await lookupBusinessNumber(id, "v21.0"), "27825550101");
    assert.equal(await lookupBusinessNumber(id, "v21.0", "27825550202"), null);
    for (const state of [{ status: "DISCONNECTED" }, { status: "PENDING" }, { account_mode: "SANDBOX" }, { account_mode: undefined }]) {
      payload = { ...connected, ...state };
      assert.equal(await lookupBusinessNumber(id, "v21.0"), null);
    }
    payload = { ...connected, id: "7654321" };
    assert.equal(await lookupBusinessNumber(id, "v21.0"), null);
    payload = { ...connected, display_phone_number: "" };
    assert.equal(await lookupBusinessNumber(id, "v21.0"), null);
    status = 403;
    payload = { error: { code: 190, message: "private provider response" } };
    assert.equal(await lookupBusinessNumber(id, "v21.0"), null);
    assert.equal(await lookupBusinessNumber("invalid", "v21.0"), null);
    assert.equal(fake.mock.callCount(), 9);
  } finally {
    if (original === undefined) delete process.env.WHATSAPP_ACCESS_TOKEN;
    else process.env.WHATSAPP_ACCESS_TOKEN = original;
  }
});
