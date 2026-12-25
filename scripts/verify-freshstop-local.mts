import assert from "node:assert/strict";
import { GET as recovery } from "../app/api/cron/recovery/route";
import { prisma as db } from "../lib/prisma";
import { localFreshStop } from "../lib/freshstop-pilot";
import { GET as preview, POST as pack } from "../app/api/pilot/freshstop/route";
import { POST as basketQuote } from "../app/api/agent/quote/route";
import { POST as checkout } from "../app/api/checkout/route";
import { GET as merchantView } from "../app/api/vendors/me/route";
import { GET as orders } from "../app/api/bookings/route";
import { POST as merchant } from "../app/api/vendors/orders/ack/route";
import { POST as driver } from "../app/api/drivers/jobs/route";
import { POST as cancel } from "../app/api/bookings/[id]/cancel/route";
import { GET as details } from "../app/api/bookings/[id]/route";
import { GET as reconcile } from "../app/api/admin/payments/route";
import { bookingLedgerBalance } from "../lib/ledger";

assert(localFreshStop());
globalThis.fetch = async () => { throw Error("External calls disabled"); };
const buyer = "fixture-buyer", vendorId = "vendor_freshstop_umkomaas";
const productId = "fixture-freshstop-pack", where = { productId };
function request(userId: string, data?: object) {
  return new Request("http://localhost/api", {
    method: data ? "POST" : "GET", body: JSON.stringify(data),
    headers: { "x-nowww-user-id": userId, "content-type": "application/json" },
  });
}
async function check(result: Promise<Response>, expected = 200) {
  const response = await result;
  const data = await response.json();
  assert.equal(response.status, expected, data.error);
  return data;
}
const review = (status = 200) => check(pack(request(buyer, { action: "review" })), status);
const confirm = (reviewId: string, status = 200) =>
  check(pack(request(buyer, { reviewId, confirmed: true })), status);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const stock = async () => (await db.pilotStock.findUniqueOrThrow({ where })).units;
async function rejectGenericBasket() {
  const rejected = await check(basketQuote(request(buyer, {
    fulfillment: "collection", items: [{ productId, quantity: 2 }],
  })), 400);
  // A missing signing key would also give a 400. Assert the catalogue refusal.
  assert.match(rejected.error, /product is no longer available/);
}
try {
  assert.equal(await db.user.count(), 0);
  for (const [id, role] of [[buyer,"USER"],["shop","VENDOR"],["courier","DRIVER"],["ops","ADMIN"]] as const) {
    await db.user.create({ data: { id, role, email: id+"@example.invalid", name: id, phone: id } });
  }
  await db.vendor.create({ data: { id: vendorId, userId: "shop", businessName: "Fixture FreshStop",
    services: ["GROCERY"], pickupVerified: true, approvalStatus: "APPROVED",
    products: { create: { id: productId, price: 65, name: "FreshStop test pack", category: "GROCERY" } } } });
  await db.pilotStock.create({ data: { productId, units: 2, paused: false } });
  await db.driver.create({ data: { userId: "courier", vehicle: "Fixture", status: "ONLINE",
    approvalStatus: "APPROVED", currentLat: -30.2061, currentLng: 30.7951,
    locationUpdatedAt: new Date(), locationAccuracy: 5 } });

  process.env.FRESHSTOP_FIXTURE = "false";
  await review(404);
  await check(preview(request(buyer)), 404);
  await rejectGenericBasket();
  process.env.FRESHSTOP_FIXTURE = "true";
  await check(pack(request("shop", { action: "review" })), 403);
  await db.vendor.update({ where: { id: vendorId }, data: { proposalOnly: true } });
  await review(409);
  await db.vendor.update({ where: { id: vendorId }, data: { proposalOnly: false } });
  for (const body of ["{", "null", "[]", "42", '{"action":"review","total":1}']) {
    await check(pack(new Request(request(buyer, {}), { body })), 400);
  }
  assert.equal(await db.pilotReview.count(), 0);
  assert.equal((await check(preview(request(buyer)))).pack.totalCents, 8000);
  assert.equal(await db.pilotReview.count(), 0);
  const first = await review();
  await check(pack(request(buyer, { reviewId: first.reviewId, confirmed: false })), 400);
  await check(pack(request(buyer, { reviewId: first.reviewId, confirmed: true, total: 1 })), 400);
  await db.product.update({ where: { id: productId }, data: { price: 70 } });
  await confirm(first.reviewId, 409);
  const expired = await review();
  await db.pilotReview.update({ where: { id: expired.reviewId }, data: { expiresAt: new Date(0) } });
  await confirm(expired.reviewId, 409);
  const changed = await review();
  await db.pilotStock.update({ where, data: { units: 1 } });
  await confirm(changed.reviewId, 409);
  assert.equal(await db.booking.count(), 0);
  const rival = await review();
  const cancelled = await confirm((await review()).reviewId);
  await confirm(rival.reviewId, 409);
  await review(409);
  await rejectGenericBasket();
  for (let i = 0; i < 2; i++)
    await check(cancel(request(buyer, {}), params(cancelled.bookingId)));
  assert.equal(await stock(), 1);
  assert.equal((await db.booking.findUniqueOrThrow({where:{id:cancelled.bookingId}})).status, "CANCELLED");
  console.log("PASS disabled, identity, consent, tamper, price, expiry, stock, sold out, cancellation replay");

  await db.pilotStock.update({ where, data: { units: 2 } });
  const quote = await review();
  assert.deepEqual([quote.unitCents, quote.deliveryCents, quote.totalCents], [7000,1500,8500]);
  assert.deepEqual(Object.keys(quote).sort(),
    ["deliveryCents", "dropoff", "expiresAt", "name", "reviewId", "totalCents", "unitCents"]);
  assert.deepEqual(Object.keys(quote.dropoff), ["address"]);
  const [a,b] = await Promise.all([confirm(quote.reviewId),confirm(quote.reviewId)]);
  assert.equal(a.bookingId, b.bookingId);
  assert.equal(await stock(), 1);
  assert.equal(await db.booking.count(), 2);
  const { bookingId } = a;
  const next = await review();
  await confirm(next.reviewId, 409);
  assert.equal(await stock(), 1);
  await db.pilotStock.update({ where, data: { paused: true } });
  await review(409);
  await rejectGenericBasket();
  await confirm(next.reviewId, 409);
  assert.equal((await confirm(quote.reviewId)).bookingId, bookingId);
  const recovered = await check(preview(request(buyer)));
  assert.equal(recovered.order.id, bookingId);
  assert.equal(recovered.pack, null);
  assert.equal(recovered.order.pickupCode, undefined);
  await db.user.create({ data: { id: "other-buyer", role: "USER", email: "other@example.invalid", name: "other", phone: "other" } });
  await check(preview(request("other-buyer")), 403);
  await db.user.delete({ where: { id: "other-buyer" } });
  const pay = (provider: string) => checkout(request(buyer, { bookingId, provider }));
  for (const provider of ["stripe", "paystack", "auto"]) await check(pay(provider), 409);
  process.env.FRESHSTOP_FIXTURE = "false";
  await check(pay("paystack"), 409);
  await check(pay("demo"), 409);
  process.env.FRESHSTOP_FIXTURE = "true";
  const demo = await check(pay("demo"));
  assert.equal(demo.booking.id, bookingId);
  assert.equal(demo.provider, "demo");
  assert.equal(demo.booking.pickupCode, undefined);
  assert.equal(demo.booking.otpCode, undefined);
  console.log("PASS reserved pack, demo-only checkout, no handover codes in checkout response");
  for (const action of ["prepare","ready"]) await check(merchant(request("shop", { bookingId, action })));
  const job = (action: string, otp?: string, status = 200) =>
    check(driver(request("courier", { bookingId, action, otp })), status);
  await job("accept");
  const receipt = async () => (await check(details(request(buyer), params(bookingId)))).booking;
  const owner = await receipt();
  assert.equal(owner.pickupCode, undefined);
  const shop = await check(merchantView(request("shop")));
  const counter = shop.recentDemand.find((row: { id: string }) => row.id === bookingId);
  assert.equal(counter.merchantStatus, "READY");
  await job("start", counter.pickupCode);
  await db.driver.update({ where: { userId: "courier" }, data: {
    currentLat: -30.2131, currentLng: 30.8042, locationUpdatedAt: new Date() } });
  await job("arrive");
  await job("complete", "invalid", 400);
  assert.equal((await receipt()).status, "ARRIVED");
  await job("complete", owner.otpCode);
  const done = await receipt();
  assert.deepEqual([done.id, done.status, done.paymentProvider, done.totalCents, done.orderLines[0].lineTotalCents],
    [bookingId, "COMPLETED", "demo", 8500, 7000]);
  assert.equal((await check(preview(request(buyer)))).order, null);
  const history = await check(orders(request(buyer)));
  assert(history.bookings.some((row: { id: string }) => row.id === bookingId));
  assert.equal(await bookingLedgerBalance(bookingId), 0);
  const sweep = await check(recovery(request("ops")));
  assert.deepEqual(sweep.errors, []);
  console.log("PASS local recovery handler (schedule unverified)");
  const ops = await check(reconcile(request("ops")));
  assert.equal(ops.exceptions, 1);
  assert.equal(ops.bookings.unbackedPayments[0].bookingId, bookingId);
  console.log("PASS …"+bookingId.slice(-6), "duplicate, pause, merchant, pickup, bad OTP then completion, receipt, ledger balanced; Ops flags absent provider event");
} finally {
  await db.$disconnect();
}
