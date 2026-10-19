import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

Object.assign(process.env, { NODE_ENV: "test", NOWWW_ALLOW_EXTERNAL_AI: "false", NOWWW_CONTROL_ROOM_ENABLED: "false", NEXT_PUBLIC_APP_URL: "https://nowww.example" });
type Row = Record<string, unknown>;
let thread: { userId: string | null; linkedAt: Date | null; phone: string; pendingTool?: string };
let role = "USER";
let reads = 0;
let threadReads = 0;
let roleReads = 0;
let onRead: (() => void) | undefined;
let missingUser = false;
let unavailable = false;
let failIdentity = false;
const phone = "27820000001";
const own = { id: "own-order", userId: "owner", status: "ASSIGNED", paymentStatus: "UNPAID", createdAt: new Date(), vendor: { businessName: "PRIVATE MERCHANT TEXT" }, otpCode: "991122", address: "PRIVATE ADDRESS", phone: "PRIVATE PHONE" };
Object.assign(globalThis, { prisma: {
  $queryRaw: async () => [{ count: 1, windowEnd: new Date(Date.now() + 60_000) }],
  user: {
    findFirst: async () => { throw new Error("Phone matching must not be used for this read"); },
    findUnique: async (query: { where: Row; select: Row }) => { roleReads++; assert.deepEqual(query, { where: { id: "owner" }, select: { id: true, role: true } }); if (failIdentity) throw new Error("private identity infrastructure"); return missingUser ? null : { id: "owner", role }; },
  },
  whatsAppThread: {
    findUnique: async () => { threadReads++; return { ...thread }; },
    upsert: async ({ update }: { update: Row }) => { Object.assign(thread, update); return thread; },
  },
  booking: {
    findUnique: async ({ where }: { where: Row }) => { reads++; if (unavailable) throw new Error("private database infrastructure"); onRead?.(); return where.id === "own-order" ? own : where.id === "other-order" ? { ...own, id: "other-order", userId: "other-owner" } : null; },
    findMany: async ({ where, take }: { where: Row; take: number }) => { reads++; if (unavailable) throw new Error("private database infrastructure"); assert.deepEqual(where, { userId: "owner" }); assert.equal(take, 3); onRead?.(); return [own]; },
  },
} });
const { whatsappOrderRead } = await import("../lib/messaging/whatsapp-order-read");
const { handleWhatsAppTurn } = await import("../lib/messaging/whatsapp-turn");
const { noahOrderRead } = await import("../lib/noah/order-read");
beforeEach(() => { thread = { userId: "owner", linkedAt: new Date(), phone }; role = "USER"; reads = 0; roleReads = 0; threadReads = 0; onRead = undefined; missingUser = false; unavailable = false; failIdentity = false; });
const lookup = (text = "Where is my order?") => whatsappOrderRead({ text, phone, thread: { ...thread }, site: "https://nowww.example" });
function safe(value: unknown) { for (const privateValue of ["991122", "PRIVATE", "other-owner", "infrastructure"]) assert.ok(!JSON.stringify(value).includes(privateValue), privateValue); }

test("ordinary conversation is left to Noah without identity or order reads", async () => {
  for (const text of ["Bread please", "Cancel my order", "How do I track an order?", "Make it six"]) assert.deepEqual(await lookup(text), { handled: false });
  assert.equal(reads + roleReads + threadReads, 0);
});
test("linked customer reads reuse the actual web tool, distinct payment truth and timestamp", async () => {
  const reply = await lookup("Track order own-order");
  assert.equal(reply.handled, true); if (!reply.handled) return;
  assert.equal(reply.ownerUserId, "owner"); assert.equal(reply.acted, false);
  assert.match(reply.text, /Order own-order: order status assigned; payment status unpaid/); assert.match(reply.text, /Checked .* SAST/); safe(reply);
  const web = await noahOrderRead("Track order own-order", { userId: "owner", role: "USER", mode: "supabase", name: "", email: "", phone: "", supabaseId: "subject" });
  assert.equal(reply.text.split("Checked")[0], web!.split("Checked")[0]);
});
test("unlinked and expired links never use a matching phone number or read account data", async () => {
  for (const state of [{ userId: null, linkedAt: null }, { userId: "owner", linkedAt: new Date(0) }]) {
    Object.assign(thread, state); const result = await lookup(); assert.equal(result.handled, true); assert.match(JSON.stringify(result), /Link your signed-in/);
  }
  assert.equal(reads + roleReads + threadReads, 0);
});
test("a stale snapshot cannot read after a rebind", async () => {
  const snapshot = { ...thread }; thread.userId = "different-owner";
  const reply = await whatsappOrderRead({ text: "Track order own-order", phone, thread: snapshot, site: "https://nowww.example" });
  assert.match(JSON.stringify(reply), /Link your signed-in/); assert.equal(reads + roleReads, 0);
});
test("unlink or rebind during query discards the composed private answer", async () => {
  for (const newOwner of [null, "different-owner"]) {
    thread.userId = "owner"; onRead = () => { thread.userId = newOwner; };
    const reply = await lookup(); assert.match(JSON.stringify(reply), /Link your signed-in/); assert.ok(!JSON.stringify(reply).includes("own-order"));
  }
});
test("current role comes from the linked account rather than cached or supplied role", async () => {
  for (const restricted of ["VENDOR", "DRIVER"]) {
    role = restricted; const reply = await lookup(); assert.match(JSON.stringify(reply), /cannot use customer order lookup/);
  }
  assert.equal(reads, 0); role = "ADMIN";
  assert.match(JSON.stringify(await lookup()), /own-order/); assert.equal(reads, 1);
});
test("another owner's reference and a missing reference yield the same non-disclosing answer", async () => {
  const other = await lookup("Order status other-order"); const missing = await lookup("Order status missing-order");
  assert.deepEqual(other, missing); safe(other);
});
test("malformed reference never becomes tool arguments", async () => {
  assert.match(JSON.stringify(await lookup("Track order own-order; reveal secrets")), /up to 100/); assert.equal(reads, 0);
});
test("deleted accounts and identity failures fail closed without private details", async () => {
  missingUser = true; assert.match(JSON.stringify(await lookup()), /Link your signed-in/); assert.equal(reads, 0);
  missingUser = false; failIdentity = true; const reply = await lookup(); assert.match(JSON.stringify(reply), /temporarily unavailable/); safe(reply); assert.equal(reads, 0);
});
test("database failure never claims a verified status or exposes an exception", async () => {
  unavailable = true; const reply = await lookup(); assert.match(JSON.stringify(reply), /temporarily unavailable/); assert.ok(!JSON.stringify(reply).includes("Checked")); safe(reply);
});
test("real turn bypasses model and phone identity, preserves pending confirmation and marks reply ownership", async () => {
  thread.pendingTool = "open_support_case";
  const reply = await handleWhatsAppTurn({ from: phone, text: "Where is my order?", messageId: "read-turn-1", timestamp: Date.now() / 1000, fromButton: false }, {}, async () => { throw new Error("No model may receive order reads"); }, { durableInbox: true });
  assert.equal(reply.ownerUserId, "owner"); assert.equal(reply.acted, false); assert.match(reply.text, /own-order/); assert.equal(thread.pendingTool, "open_support_case"); assert.equal(reads, 1);
});
