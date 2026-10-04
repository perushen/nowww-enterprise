/**
 * Prove the domain against a real PostgreSQL database.
 *
 * Every test in `tests/` is isolated: the database, the payment provider and the
 * push service are all stubs. That proves the logic is coherent. It does not prove
 * it survives a real database, and the difference is not academic — unique
 * indexes, foreign keys, enum values, transaction isolation and `updatedAt`
 * behaviour only exist there. A suite that never meets PostgreSQL cannot tell you
 * that a reference you rely on for idempotency is actually unique.
 *
 * So this script runs the awkward paths against a real database and asserts on
 * what the database itself did. It creates fabricated accounts and orders, so it
 * is gated by the same destination guard as every other fixture script: local by
 * default, anywhere else needs a deliberate second flag, production refused.
 *
 * It cleans up after itself, including after a failure.
 *
 *   ALLOW_MOCK_DATA=true DATABASE_URL=postgresql://... npx tsx scripts/verify-database.mts
 */

import { randomUUID } from "node:crypto";
import { assertFixtureDatabase } from "./fixture-target";

if (process.env.ALLOW_MOCK_DATA !== "true") {
  console.error("Refusing to run: set ALLOW_MOCK_DATA=true. This script writes fabricated accounts and orders.");
  process.exit(1);
}
if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run with NODE_ENV=production.");
  process.exit(1);
}
assertFixtureDatabase();

// Rewards have to be on for this to prove anything about them.
process.env.NOWWW_REWARDS_ENABLED = "true";
process.env.NOWWW_REWARD_CASHBACK_RATE ||= "0.05";
process.env.NOWWW_REWARD_WELCOME_CENTS ||= "1000";
process.env.NOWWW_REWARD_REFERRER_CENTS ||= "2500";
process.env.NOWWW_REWARD_REFEREE_CENTS ||= "2500";
process.env.NOWWW_REWARD_MISSION_CENTS ||= "500";
process.env.NOWWW_ENTERPRISE_DEMO ||= "true";

const { prisma } = await import("../lib/prisma");
const rewards = await import("../lib/rewards/ledger");
const redemption = await import("../lib/rewards/redemption");
const referrals = await import("../lib/rewards/referrals");
const earn = await import("../lib/rewards/earn");
const ledger = await import("../lib/ledger");
const chat = await import("../lib/chat");
const chatAccess = await import("../lib/chat-access");

const run = randomUUID().slice(0, 8);
const tag = `verify-${run}`;
let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function eq(name: string, actual: unknown, expected: unknown) {
  check(name, actual === expected, `expected ${String(expected)}, got ${String(actual)}`);
}

const created = {
  users: [] as string[], vendors: [] as string[], products: [] as string[], bookings: [] as string[],
  // Transfer payouts carry a uuid reference rather than the run tag, and
  // PayoutRecipient has no foreign key to cascade from, so both are tracked by
  // hand or this script leaves fixtures behind in a real database.
  payouts: [] as string[], payoutRecipients: [] as string[],
};

async function makeUser(role: "USER" | "VENDOR" | "DRIVER", label: string) {
  const user = await prisma.user.create({
    data: {
      email: `${tag}-${label}@test.invalid`,
      phone: `+2799${String(Date.now()).slice(-7)}${created.users.length}`,
      name: `${label} Tester`,
      role,
    },
  });
  created.users.push(user.id);
  return user;
}

async function cleanup() {
  // Order matters even with cascades, because not every relation cascades.
  try {
    // Payouts are not tied to a booking, so they are removed by the run tag
    // every reference in this script carries.
    await prisma.payout.deleteMany({ where: { reference: { startsWith: `${tag}-` } } });
    await prisma.payout.deleteMany({ where: { reference: { in: created.payouts } } });
    await prisma.payoutRecipient.deleteMany({ where: { id: { in: created.payoutRecipients } } });
    await prisma.rewardEntry.deleteMany({ where: { userId: { in: created.users } } });
    await prisma.referral.deleteMany({ where: { referrerId: { in: created.users } } });
    await prisma.message.deleteMany({ where: { conversation: { bookingId: { in: created.bookings } } } });
    await prisma.conversationParticipant.deleteMany({ where: { conversation: { bookingId: { in: created.bookings } } } });
    await prisma.conversation.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.ledgerEntry.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.orderLine.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.bookingEvent.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.supportMessage.deleteMany({ where: { case: { bookingId: { in: created.bookings } } } });
    await prisma.supportCase.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.dispatchOffer.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.notificationDelivery.deleteMany({ where: { notification: { userId: { in: created.users } } } });
    await prisma.notification.deleteMany({ where: { userId: { in: created.users } } });
    await prisma.pushDevice.deleteMany({ where: { userId: { in: created.users } } });
    await prisma.booking.deleteMany({ where: { id: { in: created.bookings } } });
    await prisma.product.deleteMany({ where: { id: { in: created.products } } });
    await prisma.driver.deleteMany({ where: { userId: { in: created.users } } });
    await prisma.vendor.deleteMany({ where: { id: { in: created.vendors } } });
    await prisma.user.deleteMany({ where: { id: { in: created.users } } });
  } catch (e) {
    console.error("cleanup failed:", e);
  }
}

try {
  console.log(`\nNOWWW database verification · run ${run}\n`);

  // ---------------------------------------------------------------- the actors
  const customer = await makeUser("USER", "customer");
  const friend = await makeUser("USER", "friend");
  const merchantUser = await makeUser("VENDOR", "merchant");
  const driverUser = await makeUser("DRIVER", "driver");

  const vendor = await prisma.vendor.create({
    data: {
      userId: merchantUser.id,
      businessName: `${tag} Store`,
      services: ["GROCERY"],
      approvalStatus: "APPROVED",
    },
  });
  created.vendors.push(vendor.id);

  const product = await prisma.product.create({
    data: { vendorId: vendor.id, name: `${tag} milk`, price: 34.99, category: "grocery", available: true },
  });
  created.products.push(product.id);

  const driver = await prisma.driver.create({
    data: { userId: driverUser.id, vehicle: "Test car", approvalStatus: "APPROVED", status: "ONLINE" },
  });

  console.log("Money: an order, its credit, and whether the books balance");

  const orderId = `${tag}-order`;
  const booking = await prisma.booking.create({
    data: {
      id: orderId, userId: customer.id, type: "GROCERY", status: "PENDING",
      paymentStatus: "UNPAID", total: 200, totalCents: 20_000, currency: "zar",
      vendorId: vendor.id, fulfillment: "delivery", merchantStatus: "AWAITING_PAYMENT",
      pickup: { address: "Pickup", lat: -29.72, lng: 31.07 },
      dropoff: { address: "Dropoff", lat: -29.73, lng: 31.08 },
    },
  });
  created.bookings.push(booking.id);
  await prisma.orderLine.create({
    data: {
      id: `${orderId}:line:0`, bookingId: booking.id, productId: product.id, vendorId: vendor.id,
      nameSnapshot: product.name, categorySnapshot: "GROCERY", unitCents: 5000, quantity: 2, lineTotalCents: 10_000,
    },
  });

  // ------------------------------------------------- idempotency, for real
  const granted = await rewards.grantReward({
    userId: customer.id, amountCents: 5000, kind: "OPERATOR_GRANT",
    reason: "Verification credit", reference: `${tag}:grant`,
  });
  check("credit is granted", Boolean(granted));
  const twice = await rewards.grantReward({
    userId: customer.id, amountCents: 5000, kind: "OPERATOR_GRANT",
    reason: "Verification credit", reference: `${tag}:grant`,
  });
  // The unique index is doing this, not a prior read. That is the part a stub
  // cannot prove.
  eq("a duplicate reference is refused by the database itself", twice, null);

  const balance = await rewards.rewardBalance(customer.id);
  eq("the balance reads back from PostgreSQL", balance.availableCents, 5000);

  // ------------------------------------------------- concurrent reservations
  const applied = await redemption.applyCreditToBooking({
    bookingId: booking.id, userId: customer.id, requestedCents: 5000,
  });
  check("credit is applied to the order", applied.ok);
  if (applied.ok) {
    eq("the amount due is reduced", applied.amountDueCents, 15_000);
    eq("the credit applied is recorded", applied.creditAppliedCents, 5000);
  }

  const afterApply = await rewards.rewardBalance(customer.id);
  eq("reserved credit no longer counts as available", afterApply.availableCents, 0);

  // Two orders racing for the same credit. At read-committed both would believe
  // there was enough; the serializable transaction is what stops that.
  const second = await prisma.booking.create({
    data: {
      id: `${tag}-order-2`, userId: customer.id, type: "GROCERY", status: "PENDING",
      paymentStatus: "UNPAID", total: 200, totalCents: 20_000, currency: "zar",
      vendorId: vendor.id, fulfillment: "collection", merchantStatus: "AWAITING_PAYMENT",
    },
  });
  created.bookings.push(second.id);
  const raced = await rewards.reserveCredit({
    userId: customer.id, bookingId: second.id, requestedCents: 5000, orderTotalCents: 20_000,
  });
  eq("the same credit cannot be promised to a second order", raced.ok, false);

  // ------------------------------------------------- settlement and the ledger
  // A live provider: a demo settlement is test money, which earns no rewards.
  await prisma.booking.update({
    where: { id: booking.id },
    data: { paymentStatus: "PAID", paidAt: new Date(), merchantStatus: "PENDING", paymentProvider: "stripe" },
  });
  await rewards.commitReservation(booking.id);
  const settled = await ledger.postSettlement(booking.id);
  check("settlement posts entries", settled > 0);

  const money = await ledger.resolveBookingMoney(booking.id);
  eq("the order is still worth its full value", money?.totalCents, 20_000);
  eq("the customer is charged the amount due", money?.chargedCents, 15_000);
  eq("the platform funded the credit", money?.creditCents, 5000);

  const entries = await prisma.ledgerEntry.findMany({ where: { bookingId: booking.id } });
  const charge = entries.find((e) => e.reference.endsWith(":charge"));
  const credit = entries.find((e) => e.reference.endsWith(":reward-credit"));
  const merchandise = entries.find((e) => e.reference.endsWith(":merchandise"));
  eq("the charge entry is the amount actually paid", charge?.amountCents, 15_000);
  eq("the reward credit entry is named, not hidden in an adjustment", credit?.entryType, "REWARD_CREDIT");
  eq("the merchant is still owed the full goods value", merchandise?.amountCents, -10_000);
  eq("a settled booking balances to zero", await ledger.bookingLedgerBalance(booking.id), 0);

  // A replayed settlement must not pay anyone twice.
  await ledger.postSettlement(booking.id);
  eq("a replayed settlement writes nothing", (await prisma.ledgerEntry.count({ where: { bookingId: booking.id } })), entries.length);

  console.log("\nChat: a thread that only exists because the booking says so");

  await prisma.booking.update({ where: { id: booking.id }, data: { status: "ASSIGNED", driverId: driver.id } });
  const chatBooking = (await prisma.booking.findUnique({
    where: { id: booking.id },
    select: chatAccess.CHAT_BOOKING_SELECT,
  })) as unknown as Parameters<typeof chat.ensureConversation>[0];

  const conversation = await chat.ensureConversation(chatBooking, "CUSTOMER_DRIVER");
  check("a conversation is created", Boolean(conversation));
  const again = await chat.ensureConversation(chatBooking, "CUSTOMER_DRIVER");
  // The unique (bookingId, kind) pair is what makes this idempotent in the
  // database rather than only in the handler.
  eq("opening it twice returns the same thread", again?.id, conversation?.id);

  if (conversation) {
    const clean = chat.redactContactDetails("call me on 082 111 2222 or sipho@example.com");
    check("contact details are removed before storage", clean.redacted);
    await chat.appendMessage({
      conversationId: conversation.id, senderId: customer.id, senderType: "CUSTOMER",
      kind: "TEXT", body: clean.body, redacted: clean.redacted,
    });
    const stored = await prisma.message.findFirst({ where: { conversationId: conversation.id, kind: "TEXT" } });
    eq("the number was never written to the database", stored?.body.includes("082"), false);

    const asDriver = await chatAccess.loadThread(conversation.id, driverUser.id);
    check("the assigned General can read the thread", Boolean(asDriver));
    const asStranger = await chatAccess.loadThread(conversation.id, friend.id);
    eq("a stranger cannot", asStranger, null);

    // Released from the job. Authority is re-derived, so the row surviving is not
    // enough to keep access.
    await prisma.booking.update({ where: { id: booking.id }, data: { driverId: null, status: "PENDING" } });
    const afterRelease = await chatAccess.loadThread(conversation.id, driverUser.id);
    eq("a released General loses the thread immediately", afterRelease, null);
    await prisma.booking.update({ where: { id: booking.id }, data: { driverId: driver.id, status: "ASSIGNED" } });
  }

  console.log("\nRewards: earning on completion, and a refund putting it all back");

  await prisma.booking.update({ where: { id: booking.id }, data: { status: "COMPLETED" } });
  const earned = await earn.earnOnCompletion(booking.id);
  check("a completed order earns cashback", earned.cashbackCents > 0);
  eq("cashback is 5% of the order", earned.cashbackCents, 1000);
  check("a first order earns its welcome credit", earned.welcomeCents > 0);

  const earnedTwice = await earn.earnOnCompletion(booking.id);
  eq("earning twice earns nothing the second time", earnedTwice.cashbackCents, 0);

  const beforeRefund = await rewards.rewardBalance(customer.id);
  check("the customer has credit to lose", beforeRefund.availableCents > 0);

  await ledger.postFullRefundReversal(booking.id, "Verification refund");
  eq("a refunded booking still balances", await ledger.bookingLedgerBalance(booking.id), 0);

  const afterRefund = await rewards.rewardBalance(customer.id);
  // The credit that was spent comes back; the credit that was earned goes away.
  eq("spent credit is returned to the customer", afterRefund.availableCents, 5000);

  console.log("\nReferrals: paid after the order, and only once");

  const code = await referrals.referralCodeFor(customer.id);
  check("a referral code is allocated", Boolean(code));
  const claim = await referrals.claimReferral({ refereeId: friend.id, code: code! });
  check("the friend's account is attributed", claim.ok);
  const doubleClaim = await referrals.claimReferral({ refereeId: friend.id, code: code! });
  // Same code, so this is the idempotent answer rather than a refusal.
  check("claiming the same code twice is idempotent", doubleClaim.ok);

  const selfClaim = await referrals.claimReferral({ refereeId: customer.id, code: code! });
  eq("you cannot refer yourself", selfClaim.ok, false);

  const friendOrder = await prisma.booking.create({
    data: {
      id: `${tag}-friend-order`, userId: friend.id, type: "GROCERY", status: "COMPLETED",
      paymentStatus: "PAID", total: 100, totalCents: 10_000, currency: "zar",
      vendorId: vendor.id, fulfillment: "collection", merchantStatus: "READY", paidAt: new Date(),
    },
  });
  created.bookings.push(friendOrder.id);
  await earn.earnOnCompletion(friendOrder.id);

  const heldBalance = await rewards.rewardBalance(customer.id);
  eq("referral credit is held, not paid", heldBalance.pendingCents, 2500);

  // The hold expires. The qualifying order is still good, so it pays.
  const referral = await prisma.referral.findUnique({ where: { refereeId: friend.id } });
  await prisma.referral.update({
    where: { id: referral!.id },
    data: { qualifiedAt: new Date(Date.now() - 30 * 86_400_000) },
  });
  const released = await referrals.releaseMaturedReferrals();
  eq("the matured referral is released", released.released, 1);
  const paidBalance = await rewards.rewardBalance(customer.id);
  eq("and the credit becomes spendable", paidBalance.availableCents, 7500);
  eq("with nothing left on hold", paidBalance.pendingCents, 0);

  console.log("\nExpiry: a lot that ran out of time, and only what was left of it");

  const lot = await rewards.grantReward({
    userId: friend.id, amountCents: 4000, kind: "OPERATOR_GRANT",
    reason: "Expiring credit", reference: `${tag}:expiring`,
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  await rewards.reserveCredit({
    userId: friend.id, bookingId: friendOrder.id, requestedCents: 1000, orderTotalCents: 10_000,
  });
  await rewards.commitReservation(friendOrder.id);

  // R40 granted, R10 of it spent. The friend also holds referral and welcome
  // credit, so the assertion is about this lot's contribution and not the whole
  // balance — that is the arithmetic being proved.
  const withLot = await rewards.rewardBalance(friend.id);
  const lotView = withLot.lots.find((row) => row.id === lot!.id);
  eq("the lot shows what is left of it, not what was granted", lotView?.remainingCents, 3000);

  await prisma.rewardEntry.update({
    where: { id: lot!.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  const expired = await rewards.expireLots();
  check("the expired lot is retired", expired >= 1);

  const afterExpiry = await rewards.rewardBalance(friend.id);
  eq(
    "expiry removes exactly what was left of it, not what it was granted",
    withLot.availableCents - afterExpiry.availableCents,
    3000,
  );
  eq("and the lot is gone from the balance", afterExpiry.lots.some((row) => row.id === lot!.id), false);
  const consumers = await prisma.rewardEntry.count({ where: { lotId: lot!.id } });
  eq("what was spent against it is still recorded", consumers, 1);

  console.log("\nAudit: what the trail actually recorded");
  const events = await prisma.bookingEvent.findMany({
    where: { bookingId: booking.id },
    select: { event: true },
  });
  const names = events.map((e) => e.event);
  check("the credit application is in the trail", names.includes("CREDIT_APPLIED"));
  check("nothing in the trail quotes a message body", !JSON.stringify(events).includes("082"));

  console.log("\nThe car: a registration an operator can find, and a change that returns to review");

  const { readVehicleIdentity, vehicleChanged } = await import("../lib/vehicle");
  const plateDriverUser = await makeUser("DRIVER", "plate");
  const firstCar = readVehicleIdentity({ make: "Toyota", model: "Corolla", year: "2019", plate: "CA 123-456", color: "White" });
  const drv = await prisma.driver.create({
    data: { userId: plateDriverUser.id, vehicle: "Toyota Corolla (2019) White", rideProduct: "go", status: "OFFLINE", ...firstCar },
  });
  // cleanup() already removes drivers by userId, so no separate list is needed.

  // Stored as a value, not folded into prose on another row.
  const stored = await prisma.driver.findUnique({ where: { id: drv.id } });
  eq("the registration is stored normalised", stored?.plate, "CA123456");
  eq("and the make survives as its own field", stored?.vehicleMake, "Toyota");
  eq("and the year as a number", stored?.vehicleYear, 2019);

  // The thing this exists for: an operator can search by it.
  const found = await prisma.driver.findMany({ where: { plate: "CA123456" }, select: { id: true } });
  check("an operator can find the car by its registration", found.some((d) => d.id === drv.id));

  // A driver approved on one car must not be able to swap the registration and
  // stay approved. Before this, only the display string was compared.
  await prisma.driver.update({ where: { id: drv.id }, data: { approvalStatus: "APPROVED", status: "ONLINE" } });
  const swapped = readVehicleIdentity({ make: "Toyota", model: "Corolla", year: "2019", plate: "ND 999-999", color: "White" });
  check("swapping the plate reads as a different car", vehicleChanged(stored!, swapped));
  const sameAgain = readVehicleIdentity({ make: "Toyota", model: "Corolla", year: 2019, plate: "ca123456", color: "White" });
  check("re-submitting the same car does not", !vehicleChanged(stored!, sameAgain));

  // And the consequence actually lands on the row.
  await prisma.driver.update({
    where: { id: drv.id },
    data: { ...swapped, approvalStatus: "SUBMITTED", status: "OFFLINE", approvalNote: "Onboarding details changed after approval. Re-review required.", approvedById: null },
  });
  const afterSwap = await prisma.driver.findUnique({ where: { id: drv.id } });
  eq("a new registration returns the driver to review", afterSwap?.approvalStatus, "SUBMITTED");
  eq("and takes them offline, so they cannot be dispatched meanwhile", afterSwap?.status, "OFFLINE");
  eq("with the registration updated", afterSwap?.plate, "ND999999");

  console.log("\nPayouts: what is owed, what has been paid, and the difference");

  const payouts = await import("../lib/payouts");
  // A payout is an operator's assertion that money left, so it is attributable.
  const operator = await makeUser("USER", "operator");
  const operatorId = operator.id;
  const payVendorUser = await makeUser("VENDOR", "payvendor");
  const payVendor = await prisma.vendor.create({
    data: { userId: payVendorUser.id, businessName: `${tag} Payable`, services: ["GROCERY"], approvalStatus: "APPROVED" },
  });
  created.vendors.push(payVendor.id);
  const payProduct = await prisma.product.create({
    data: { vendorId: payVendor.id, name: `${tag} Loaf`, price: 50, category: "GROCERY", available: true },
  });
  created.products.push(payProduct.id);

  async function payableOrder(suffix: string, status: "PENDING" | "COMPLETED" | "CANCELLED", goodsCents: number) {
    const id = `${tag}-pay-${suffix}`;
    const b = await prisma.booking.create({
      data: {
        id, userId: customer.id, type: "GROCERY", status,
        paymentStatus: "PAID", total: goodsCents / 100, totalCents: goodsCents, currency: "zar",
        vendorId: payVendor.id, fulfillment: "delivery", merchantStatus: "PENDING",
        pickup: { address: "Pickup", lat: -29.72, lng: 31.07 },
        dropoff: { address: "Dropoff", lat: -29.73, lng: 31.08 },
      },
    });
    created.bookings.push(b.id);
    await prisma.orderLine.create({
      data: {
        id: `${id}:line:0`, bookingId: b.id, productId: payProduct.id, vendorId: payVendor.id,
        nameSnapshot: payProduct.name, categorySnapshot: "GROCERY", unitCents: goodsCents, quantity: 1, lineTotalCents: goodsCents,
      },
    });
    await ledger.postSettlement(b.id);
    return b;
  }

  // Delivered and paid for: the merchant is owed the goods value.
  await payableOrder("done", "COMPLETED", 30_000);
  let owed = await payouts.owedToMerchant(payVendor.id);
  eq("a delivered order makes the merchant payable", owed.owedCents, 30_000);
  eq("and none of it is held back", owed.unsettledCents, 0);
  eq("so all of it is ready to pay", owed.readyCents, 30_000);

  // Paid for but not delivered: allocated, and not safe to pay yet.
  await payableOrder("open", "PENDING", 12_000);
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("an order still in progress is still owed", owed.owedCents, 42_000);
  eq("but is reported as unsettled", owed.unsettledCents, 12_000);
  eq("so only the delivered part is ready", owed.readyCents, 30_000);

  /**
   * CANCELLING AN ORDER MUST NOT MAKE ITS MONEY PAYABLE.
   *
   * Allocations are posted when money arrives, not when the service completes,
   * so a paid order that is cancelled still carries the merchant's goods value.
   * Its reversal is posted only when a refund PROCESSES. Before this was fixed,
   * cancelling moved the goods value out of "unsettled" and straight into
   * "ready" -- so the platform offered a merchant money it was at that moment
   * trying to return to the customer. Measured: R0 ready before the
   * cancellation, R150 after.
   */
  await payableOrder("cancelled", "CANCELLED", 9_000);
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("a cancelled order is still allocated", owed.owedCents, 51_000);
  eq("and is held back, because its refund has not cleared", owed.unsettledCents, 21_000);
  eq("so cancelling does not make money payable", owed.readyCents, 30_000);

  // And once the refund clears, the reversal nets it to zero on its own, so the
  // hold releases itself rather than needing anything to remember it.
  await ledger.postFullRefundReversal(`${tag}-pay-cancelled`, "Cancellation refund");
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("a refunded cancellation leaves nothing owed for it", owed.owedCents, 42_000);
  eq("and nothing held for it", owed.unsettledCents, 12_000);
  eq("and the rest is unaffected", owed.readyCents, 30_000);

  // An operator records the EFT they actually made.
  await payouts.recordPayout({
    recipient: "MERCHANT", vendorId: payVendor.id, amountCents: 30_000,
    reference: `${tag}-eft-001`, recordedById: operatorId, note: "Weekly run",
  });
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("recording a payout reduces what is owed", owed.owedCents, 12_000);
  eq("and is remembered as paid", owed.paidCents, 30_000);

  // The same bank reference twice must not pay them down twice.
  await payouts.recordPayout({
    recipient: "MERCHANT", vendorId: payVendor.id, amountCents: 30_000,
    reference: `${tag}-eft-001`, recordedById: operatorId,
  });
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("submitting the same reference again changes nothing", owed.owedCents, 12_000);

  // A bounced payout is a status, not a deletion: the merchant is owed again.
  await payouts.reversePayout(`${tag}-eft-001`, "Returned by the bank");
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("a reversed payout puts the money back on the balance", owed.owedCents, 42_000);

  // THE TRAP. A refund reverses the original entries with the opposite sign but
  // writes them as ADJUSTMENT, keeping the vendorId. Summing by entryType would
  // count the charge and miss the reversal, leaving a merchant looking owed for
  // goods that were refunded. This sums by account, so it nets.
  const refunded = await payableOrder("refunded", "COMPLETED", 25_000);
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("a new order adds to the balance", owed.owedCents, 67_000);
  await ledger.postFullRefundReversal(refunded.id, "verification refund");
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("and a refund takes it back off, reversal entries and all", owed.owedCents, 42_000);

  // The General's side, through the same path.
  const rideId = `${tag}-pay-ride`;
  const ride = await prisma.booking.create({
    data: {
      id: rideId, userId: customer.id, type: "RIDE", status: "COMPLETED",
      paymentStatus: "PAID", total: 100, totalCents: 10_000, currency: "zar",
      fulfillment: "delivery", merchantStatus: "PENDING", driverId: drv.id,
      pickup: { address: "Pickup", lat: -29.72, lng: 31.07 },
      dropoff: { address: "Dropoff", lat: -29.73, lng: 31.08 },
    },
  });
  created.bookings.push(ride.id);
  await ledger.postSettlement(ride.id);
  await ledger.postCompletion(ride.id, drv.id);
  const driverOwed = await payouts.owedToDriver(drv.id);
  check("a General who completed a trip is owed their share", driverOwed.owedCents > 0,
    `owed ${driverOwed.owedCents}`);
  eq("which is the configured share of the fare", driverOwed.owedCents, ledger.driverShareCents(10_000));

  // And the books are still what they were: payouts are not ledger entries.
  eq("recording payouts did not disturb the booking ledger", await ledger.bookingLedgerBalance(ride.id), 0);

  console.log("\nTransfers: money in flight, and the two ways it goes wrong");

  // The provider's code for a bank account. The account number itself is never
  // stored, so there is nothing here that looks like one.
  const remembered = await payouts.rememberRecipient({
    recipient: "MERCHANT", vendorId: payVendor.id, recipientCode: `RCP_${tag}`,
    bankName: "FNB", last4: "5678", accountName: `${tag} Payable`, createdById: operatorId,
  });
  created.payoutRecipients.push(remembered.id);
  check("a bank account is remembered by the provider's code, not its number",
    remembered.recipientCode === `RCP_${tag}` && remembered.last4 === "5678");
  const storedColumns = Object.keys(remembered);
  check("and the row has no column that could hold an account number",
    !storedColumns.some((column) => /accountnumber|account_no|iban/i.test(column)),
    storedColumns.join(", "));

  // Re-entering the details replaces them in place rather than making a second
  // live account for the same merchant.
  const replaced = await payouts.rememberRecipient({
    recipient: "MERCHANT", vendorId: payVendor.id, recipientCode: `RCP_${tag}_new`,
    bankName: "Standard Bank", last4: "4321", accountName: `${tag} Payable`, createdById: operatorId,
  });
  eq("re-entering the details replaces them rather than adding a second account", replaced.id, remembered.id);
  eq("and the new code is the one that will be paid", replaced.recipientCode, `RCP_${tag}_new`);

  owed = await payouts.owedToMerchant(payVendor.id);
  const owedBeforeTransfer = owed.owedCents;
  eq("nothing is in flight before a transfer is started", owed.inFlightCents, 0);

  // A row exists BEFORE the provider is asked, so money cannot leave with
  // nothing in this system pointing at it.
  const inFlight = await payouts.beginTransferPayout({
    recipient: "MERCHANT", vendorId: payVendor.id, amountCents: 20_000,
    recipientCode: `RCP_${tag}_new`, recordedById: operatorId, note: "First transfer",
  });
  created.payouts.push(inFlight.reference);
  eq("a started transfer is pending, not paid", inFlight.status, "PENDING");
  check("and carries the account it is going to", inFlight.recipientCode === `RCP_${tag}_new`);
  check("under a reference the provider will refuse to take twice",
    /^nowww-payout-[0-9a-f-]{36}$/.test(inFlight.reference), inFlight.reference);

  owed = await payouts.owedToMerchant(payVendor.id);
  eq("money in flight is not counted as paid", owed.paidCents, 0);
  eq("it is still owed", owed.owedCents, owedBeforeTransfer);
  eq("but it is reported as moving", owed.inFlightCents, 20_000);
  eq("and it is not available to send again", owed.readyCents, owedBeforeTransfer - owed.unsettledCents - 20_000);

  // THE DOUBLE PAYMENT. An operator refreshing a screen and pressing pay twice
  // is the likeliest way this platform sends the same money twice, so the second
  // attempt is refused rather than queued.
  let secondRefused = "";
  try {
    await payouts.beginTransferPayout({
      recipient: "MERCHANT", vendorId: payVendor.id, amountCents: 20_000,
      recipientCode: `RCP_${tag}_new`, recordedById: operatorId,
    });
  } catch (err) {
    secondRefused = err instanceof Error ? err.message : String(err);
  }
  check("a second transfer while one is in flight is refused", /already in progress/i.test(secondRefused), secondRefused);
  eq("and no second row was written", (await prisma.payout.count({ where: { vendorId: payVendor.id, status: "PENDING" } })), 1);

  // The provider reports success. Only then is it paid.
  await payouts.settleTransferPayout({ reference: inFlight.reference, status: "RECORDED", transferCode: `TRF_${tag}` });
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("a successful transfer becomes paid", owed.paidCents, 20_000);
  eq("and stops being in flight", owed.inFlightCents, 0);
  eq("and comes off what is owed", owed.owedCents, owedBeforeTransfer - 20_000);

  // The same webhook twice, and a webhook that contradicts a settled row. Both
  // must change nothing: accepting the same event from a webhook and from a
  // verification call is only safe if replaying it is inert.
  const replay = await payouts.settleTransferPayout({ reference: inFlight.reference, status: "REVERSED", note: "late contradiction" });
  eq("a later contradicting report does not move a settled payout", replay.count, 0);
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("so the balance is unchanged by the replay", owed.paidCents, 20_000);

  // A transfer that fails goes back on the balance, and the party is payable again.
  const failing = await payouts.beginTransferPayout({
    recipient: "MERCHANT", vendorId: payVendor.id, amountCents: 5_000,
    recipientCode: `RCP_${tag}_new`, recordedById: operatorId,
  });
  created.payouts.push(failing.reference);
  await payouts.settleTransferPayout({ reference: failing.reference, status: "REVERSED", note: "Rejected by the bank" });
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("a failed transfer is not paid", owed.paidCents, 20_000);
  eq("and is not left in flight", owed.inFlightCents, 0);
  const afterFailure = await payouts.beginTransferPayout({
    recipient: "MERCHANT", vendorId: payVendor.id, amountCents: 5_000,
    recipientCode: `RCP_${tag}_new`, recordedById: operatorId,
  });
  created.payouts.push(afterFailure.reference);
  check("and the merchant can be paid again once it has failed", afterFailure.status === "PENDING");
  await payouts.settleTransferPayout({ reference: afterFailure.reference, status: "REVERSED", note: "tidy up" });

  // A transfer with no account to go to, and one of nothing.
  let noAccount = "";
  try {
    await payouts.beginTransferPayout({
      recipient: "MERCHANT", vendorId: payVendor.id, amountCents: 1_000,
      recipientCode: "  ", recordedById: operatorId,
    });
  } catch (err) { noAccount = err instanceof Error ? err.message : String(err); }
  check("a transfer with no account is refused", /account it is going to/i.test(noAccount), noAccount);

  let noOperator = "";
  try {
    await payouts.beginTransferPayout({
      recipient: "MERCHANT", vendorId: payVendor.id, amountCents: 1_000,
      recipientCode: `RCP_${tag}_new`, recordedById: "",
    });
  } catch (err) { noOperator = err instanceof Error ? err.message : String(err); }
  check("and one nobody is accountable for is refused", /who entered it/i.test(noOperator), noOperator);

  // THE FROZEN MONEY. A transfer the provider never resolves stays PENDING, and
  // PENDING is not payable again -- correct while it is moving, wrong forever. If
  // nothing could release it, that merchant's money would be stuck with no way
  // out, so this is the escape hatch and it has to work on a PENDING row.
  const frozen = await payouts.beginTransferPayout({
    recipient: "MERCHANT", vendorId: payVendor.id, amountCents: 7_000,
    recipientCode: `RCP_${tag}_new`, recordedById: operatorId,
  });
  created.payouts.push(frozen.reference);
  owed = await payouts.owedToMerchant(payVendor.id);
  const frozenReady = owed.readyCents;
  eq("a transfer nobody resolves holds the money", owed.inFlightCents, 7_000);

  const frozenReleased = await payouts.reversePayout(frozen.reference, "Provider has no record of it");
  check("an operator can release it", frozenReleased);
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("and the money becomes payable again", owed.readyCents, frozenReady + 7_000);
  eq("without being counted as paid", owed.inFlightCents, 0);

  // Releasing twice must not double anything: the row is already REVERSED.
  const frozenAgain = await payouts.reversePayout(frozen.reference, "second attempt");
  check("releasing it twice changes nothing", !frozenAgain);
  owed = await payouts.owedToMerchant(payVendor.id);
  eq("so the balance is unchanged by the second attempt", owed.readyCents, frozenReady + 7_000);

  // The books, again. A transfer is still not a ledger entry.
  eq("transfers did not disturb the booking ledger", await ledger.bookingLedgerBalance(ride.id), 0);
} catch (error) {
  failures.push(`threw: ${error instanceof Error ? error.stack || error.message : String(error)}`);
  console.error("\nUnhandled failure:", error);
} finally {
  await cleanup();
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  console.log("\nFailures:");
  for (const failure of failures) console.log(` - ${failure}`);
  process.exit(1);
}
console.log("Every check ran against a real PostgreSQL database. Fixtures were removed.\n");
