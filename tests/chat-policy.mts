import assert from "node:assert/strict";
import test from "node:test";
import { chatAccess, channelsFor, closureReason, counterpartFor, type ChatBooking } from "../lib/chat/policy";
import { prepareMessage, redactContactDetails } from "../lib/chat/redact";

// Isolated: pure rules, no database and no routes. This suite is the written
// form of who may talk to whom on a booking, so it is the file to read — and
// the file to change — when that question comes up.

const CUSTOMER = { userId: "customer", role: "USER" as const };
const GENERAL = { userId: "driverUser", role: "DRIVER" as const };
const MERCHANT = { userId: "merchantUser", role: "VENDOR" as const };
const OPERATOR = { userId: "operator", role: "ADMIN" as const };
const STRANGER = { userId: "stranger", role: "USER" as const };
const OTHER_GENERAL = { userId: "otherDriverUser", role: "DRIVER" as const };

function booking(patch: Partial<ChatBooking> = {}): ChatBooking {
  return {
    id: "booking",
    userId: "customer",
    status: "ASSIGNED",
    paymentStatus: "PAID",
    vendorId: "store",
    merchantStatus: "PREPARING",
    lifecycleUpdatedAt: new Date(),
    driver: { userId: "driverUser" },
    vendor: { userId: "merchantUser", approvalStatus: "APPROVED", proposalOnly: false },
    ...patch,
  };
}

test("a booking with a General and a merchant has a channel for each", () => {
  assert.deepEqual(channelsFor(booking()), ["CUSTOMER_MERCHANT", "CUSTOMER_DRIVER"]);
  assert.deepEqual(channelsFor(booking({ driver: null })), ["CUSTOMER_MERCHANT"]);
  assert.deepEqual(channelsFor(booking({ vendorId: null, vendor: null })), ["CUSTOMER_DRIVER"]);
  assert.deepEqual(channelsFor(booking({ driver: null, vendor: null })), []);
});

test("a proposal or unapproved merchant has nobody on the other end", () => {
  const proposal = booking({ vendor: { userId: "merchantUser", approvalStatus: "APPROVED", proposalOnly: true } });
  assert.equal(counterpartFor(proposal, "CUSTOMER_MERCHANT"), null);
  assert.equal(chatAccess(proposal, "CUSTOMER_MERCHANT", CUSTOMER).read, false);

  const pending = booking({ vendor: { userId: "merchantUser", approvalStatus: "SUBMITTED", proposalOnly: false } });
  assert.equal(counterpartFor(pending, "CUSTOMER_MERCHANT"), null);
});

test("the two sides of a live delivery can talk to each other", () => {
  const live = booking();
  for (const actor of [CUSTOMER, GENERAL]) {
    const verdict = chatAccess(live, "CUSTOMER_DRIVER", actor);
    assert.equal(verdict.send, true, `${actor.role} should be able to send`);
    assert.equal(verdict.reason, null);
    assert.deepEqual(verdict.participants, { customerId: "customer", counterpartId: "driverUser" });
  }
  assert.equal(chatAccess(live, "CUSTOMER_MERCHANT", MERCHANT).send, true);
});

test("nobody else can see that the conversation exists", () => {
  const live = booking();
  for (const actor of [STRANGER, OTHER_GENERAL]) {
    const verdict = chatAccess(live, "CUSTOMER_DRIVER", actor);
    assert.equal(verdict.read, false);
    assert.equal(verdict.send, false);
    // Not even a reason: a reason is a confirmation that there is something here.
    assert.equal(verdict.reason, null);
    assert.equal(verdict.participants, null);
  }
});

test("a General cannot reach the merchant channel, and a merchant cannot reach the General's", () => {
  const live = booking();
  assert.equal(chatAccess(live, "CUSTOMER_MERCHANT", GENERAL).read, false);
  assert.equal(chatAccess(live, "CUSTOMER_DRIVER", MERCHANT).read, false);
});

test("a released General loses the conversation the moment someone else has the job", () => {
  const reassigned = booking({ driver: { userId: "otherDriverUser" } });
  assert.equal(chatAccess(reassigned, "CUSTOMER_DRIVER", GENERAL).read, false);
  assert.equal(chatAccess(reassigned, "CUSTOMER_DRIVER", OTHER_GENERAL).send, true);
  // And the new conversation is keyed to the new General, so it starts empty
  // rather than handing over what the customer said to the last one.
  assert.equal(counterpartFor(reassigned, "CUSTOMER_DRIVER"), "otherDriverUser");
});

test("an unpaid booking is not a messaging channel", () => {
  for (const paymentStatus of ["UNPAID", "PENDING", "FAILED"]) {
    const unpaid = booking({ paymentStatus });
    assert.equal(chatAccess(unpaid, "CUSTOMER_DRIVER", CUSTOMER).read, false);
    assert.equal(chatAccess(unpaid, "CUSTOMER_MERCHANT", CUSTOMER).read, false);
  }
});

test("the customer can read before they can send, and is told why", () => {
  const notYet = booking({ status: "PENDING" });
  const driverVerdict = chatAccess(notYet, "CUSTOMER_DRIVER", CUSTOMER);
  assert.equal(driverVerdict.read, true);
  assert.equal(driverVerdict.send, false);
  assert.match(driverVerdict.reason!, /on the way/);

  const awaiting = booking({ merchantStatus: "AWAITING_PAYMENT" });
  const merchantVerdict = chatAccess(awaiting, "CUSTOMER_MERCHANT", CUSTOMER);
  assert.equal(merchantVerdict.send, false);
  assert.match(merchantVerdict.reason!, /paid order/);
});

test("a finished booking stays readable, and stays answerable for the support window", () => {
  const justFinished = booking({ status: "COMPLETED", lifecycleUpdatedAt: new Date() });
  const fresh = chatAccess(justFinished, "CUSTOMER_DRIVER", CUSTOMER);
  assert.equal(fresh.read, true);
  assert.equal(fresh.send, true);
  assert.equal(closureReason(justFinished), null);

  const old = booking({ status: "COMPLETED", lifecycleUpdatedAt: new Date(Date.now() - 3 * 60 * 60_000) });
  const stale = chatAccess(old, "CUSTOMER_DRIVER", CUSTOMER);
  assert.equal(stale.read, true, "history is the record of what was agreed at the door");
  assert.equal(stale.send, false);
  assert.match(stale.reason!, /support case/);
  assert.match(closureReason(old)!, /completed/);

  const cancelled = booking({ status: "CANCELLED", lifecycleUpdatedAt: new Date(Date.now() - 3 * 60 * 60_000) });
  assert.match(closureReason(cancelled)!, /cancelled/);
});

test("an operator can read a conversation but never write into it", () => {
  const verdict = chatAccess(booking(), "CUSTOMER_DRIVER", OPERATOR);
  assert.equal(verdict.read, true);
  assert.equal(verdict.send, false);
  assert.match(verdict.reason!, /support/);
});

test("phone numbers and emails do not survive being typed into a message", () => {
  for (const attempt of [
    "call me on 082 111 1101",
    "0821111101",
    "+27 82 111 1101",
    "+27(82)111-1101",
    "whatsapp 27821111101 please",
    "mail me at driver@example.invalid",
  ]) {
    const { body, redacted } = redactContactDetails(attempt);
    assert.equal(redacted, true, `not redacted: ${attempt}`);
    assert.ok(!/\d{9,}/.test(body.replace(/\D/g, "")), `digits survived: ${body}`);
    assert.ok(!body.includes("@example.invalid"));
  }
});

test("ordinary numbers in an ordinary message are left alone", () => {
  for (const ordinary of [
    "I am at 12 Test Road, flat 4",
    "leave it at gate 3",
    "that is R249.99 for 2 items",
    "I will be 10 minutes",
    "unit 5B, code 4821",
  ]) {
    const { body, redacted } = redactContactDetails(ordinary);
    assert.equal(redacted, false, `wrongly redacted: ${ordinary}`);
    assert.equal(body, ordinary);
  }
});

test("a message is trimmed, bounded and never stored empty", () => {
  assert.equal(prepareMessage("   ", 1000), null);
  assert.equal(prepareMessage(42, 1000), null);
  assert.equal(prepareMessage("x".repeat(1001), 1000), null);
  assert.equal(prepareMessage("  at the gate  ", 1000)!.body, "at the gate");
  assert.equal(prepareMessage("a\n\n\n\n\nb", 1000)!.body, "a\n\nb");
  // A message that is nothing but a phone number leaves nothing worth storing.
  assert.equal(prepareMessage("0821111101", 1000)!.body, "[contact removed]");
});
