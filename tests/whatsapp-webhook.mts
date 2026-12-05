import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test", WHATSAPP_APP_SECRET: "test-secret",
  WHATSAPP_PHONE_NUMBER_ID: "12345", WHATSAPP_ACCESS_TOKEN: "test-token" });
let stored = false; let receipt = false; let fail = false; let inserts = 1;
const receiptNames: string[] = [];
Object.assign(globalThis, { prisma: {
  whatsAppInbox: { createMany: async () => {
    if (fail) throw new Error("database unavailable with private details");
    stored = true; return { count: inserts };
  } },
  opsHeartbeat: { upsert: async ({ where }: { where: { name: string } }) => {
    receipt = true; receiptNames.push(where.name);
  } },
} });
const { acceptWhatsAppWebhook } = await import("../lib/messaging/whatsapp-webhook");

function request(number = "12345", signed = true, statusOnly = false) {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
    metadata: { phone_number_id: number }, ...(statusOnly ? { statuses: [{ id: "wamid.sent", status: "delivered" }] } : { messages: [{ from: "27821234567", id: "wamid.test", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "bread" } }] }),
  } }] }] });
  return new Request("https://nowww.example/api/webhooks/whatsapp", { method: "POST", body,
    headers: signed ? { "x-hub-signature-256": "sha256=" + createHmac("sha256", "test-secret").update(body).digest("hex") } : {} });
}
test("200 and background scheduling follow durable storage, not just a receipt", async () => {
  stored = receipt = false;
  receiptNames.length = 0;
  let scheduled = false;
  const response = await acceptWhatsAppWebhook(request(), "test", () => {
    assert.equal(stored, true); assert.equal(receipt, true); scheduled = true;
  });
  assert.equal(response.status, 200); assert.equal(scheduled, true); assert.equal(stored, true);
  assert.deepEqual(receiptNames, ["webhook:whatsapp", "webhook:whatsapp:customer-inbound"]);
});
test("database failure returns 503 before acknowledgement or background work", async () => {
  stored = receipt = false; fail = true;
  try {
    const response = await acceptWhatsAppWebhook(request(), "test", () => assert.fail("must not schedule"));
    assert.equal(response.status, 503); assert.equal(stored, false); assert.equal(receipt, false);
    assert.doesNotMatch(await response.text(), /private|27821234567/);
  } finally { fail = false; }
});
test("another subscribed number does not create work or a receipt", async () => {
  stored = receipt = false;
  const response = await acceptWhatsAppWebhook(request("other"), "test", () => assert.fail("must not schedule"));
  assert.equal(response.status, 200); assert.equal(stored, false); assert.equal(receipt, false);
});
test("unsigned payloads never reach storage", async () => {
  stored = receipt = false;
  const response = await acceptWhatsAppWebhook(request("12345", false), "test", () => assert.fail("must not schedule"));
  assert.equal(response.status, 400); assert.equal(stored, false);
});

test("status-only delivery proves routing, not customer inbound, and never schedules a reply", async () => {
  stored = receipt = false;
  receiptNames.length = 0;
  const response = await acceptWhatsAppWebhook(request("12345", true, true), "test", () => assert.fail("must not schedule"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, messages: 0 });
  assert.equal(stored, false);
  assert.deepEqual(receiptNames, ["webhook:whatsapp"]);
});

test("a deduplicated retry does not advance newly stored customer evidence", async () => {
  receiptNames.length = 0;
  inserts = 0;
  try {
    let scheduled = false;
    const response = await acceptWhatsAppWebhook(request(), "test", () => { scheduled = true; });
    assert.equal(response.status, 200);
    assert.equal(scheduled, true, "a retry may wake the durable inbox worker");
    assert.deepEqual(receiptNames, ["webhook:whatsapp"]);
  } finally { inserts = 1; }
});
