import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Place, RoadRoute } from "@/lib/transport";
import { paymentMode } from "@/lib/env";
import { generateOtp } from "@/lib/otp";
import { prisma } from "@/lib/prisma";
import { recordBookingEvent } from "@/lib/booking-events";
import { commerceTypeForCategory } from "@/lib/commerce-service";
import { InventoryError, reserveInventory } from "@/lib/inventory";
import { PILOT_PROPOSAL_NO_ORDERS } from "@/lib/pilot-proposal";
import { storefrontBrandName } from "@/lib/storefront-identity";
import { pilotMerchantVisible, pilotMerchantWhere } from "@/lib/pilot-merchant-scope";
import { assertTransportServiceArea } from "@/lib/service-area";
import { ValidationError } from "@/lib/validate";
import { assertMerchantOperatingAdmission, MerchantOperatingError, readMerchantOperatingState } from "@/lib/merchant-operating-store";
import type { Prisma } from "@prisma/client";
import { assertServiceIntake, lockServiceIntake, ServiceIntakeError } from "@/lib/service-intake-store";

/**
 * A message this module wrote for the customer to read.
 *
 * Everything else that escapes here is a fault: a database that cannot be
 * reached, a missing secret, a bug. Those messages are for the log, not for the
 * caller — before this existed, `prepareQuote` failing on the catalogue query
 * answered a signed-in caller with "Can't reach database server at
 * ep-...-pooler.eu-central-1.aws.neon.tech:5432", which names our database host
 * to anyone who can hold an account. The routes show the message of a
 * CommerceError and replace anything else with a generic line.
 *
 * Deliberately a marker and nothing more: it carries no status, so adopting it
 * could not change the status any route already returns.
 */
export class CommerceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommerceError";
  }
}

export type CommerceProduct = {
  /** Optional verified product claims; absence is never interpreted as certification. */
  dietaryEvidence?: import("@/lib/product-evidence").Evidence;
  id: string;
  name: string;
  priceCents: number;
  vendorId: string;
  merchant: string;
  category: string;
  /** The merchant is listed as a proposal and cannot take a real payment. */
  proposalOnly: boolean;
  /** Handed over hot, so the customer is shown the trip time. */
  servedHot: boolean;
  /** False when nobody at the merchant has confirmed this shelf price. */
  priceConfirmed: boolean;
  stockRemaining?: number | null;
  variantLabel?: string | null;
};
 type BasketItem = { productId: string; quantity: number };
export type CommerceQuote = { id: string; userId: string; expiresAt: number; vendorId: string; merchant: string; proposalOnly?: boolean; servedHot?: boolean; indicativePricing?: boolean; type: "GROCERY" | "BEAUTY" | "FASHION"; fulfillment: "collection" | "delivery"; pickup?: Place; dropoff?: Place; route?: RoadRoute; deliveryCents?: number; testMode?: boolean; items: Array<BasketItem & { name: string; unitCents: number; variantLabel?: string }>; totalCents: number };
export function commerceType(category: string) { return commerceTypeForCategory(category); }
 function moneyCents(price: number) {
  const cents = Math.round(price * 100);
  if (!Number.isFinite(price) || !Number.isSafeInteger(cents) || cents < 50 || cents > 10000000) throw new Error("Invalid catalogue price");
  return cents;
}
export async function commerceCatalogue(): Promise<CommerceProduct[]> {
  return eligibleCommerceProducts();
}

/** Bounded, fresh catalogue lookup for a read-only Noah selection handoff. */
export async function commerceSelection(ids: string[]): Promise<CommerceProduct[]> {
  const unique = [...new Set(ids)].filter(id => typeof id === "string" && id.length <= 128).slice(0, 60);
  return unique.length ? eligibleCommerceProducts(unique) : [];
}

/**
 * How many products discovery loads: Noah's plans, search and the agent tools.
 *
 * At 250, ordered by name, a single supermarket's range pushed the end of the
 * alphabet out of sight -- "Whole chicken" and "Vanilla essence" could not be
 * planned because they were never loaded. Checkout is unaffected either way:
 * it looks up the at-most-20 ids it is given.
 */
export const DISCOVERY_LIMIT = 3000;

/** Discovery is bounded separately from checkout's validated, at-most-20 IDs. */
async function eligibleCommerceProducts(productIds?: string[]): Promise<CommerceProduct[]> {
  // Both paths enforce exactly the same availability and merchant eligibility.
  const products = await prisma.product.findMany({
    where: {
      available: true,
      OR: [{ stockRemaining: null }, { stockRemaining: { gt: 0 } }],
      vendor: { approvalStatus: "APPROVED", ...pilotMerchantWhere() },
      ...(productIds ? { id: { in: productIds } } : {}),
    },
    take: productIds ? productIds.length : DISCOVERY_LIMIT,
    orderBy: { name: "asc" },
    include: { vendor: true },
  });
  return products.filter(p => pilotMerchantVisible(p.vendorId))
    .filter(p => commerceType(p.category) && p.vendor.services.includes(commerceType(p.category)!))
    .filter(p => !/^(e2e|smoke|pilot)\b/i.test(p.vendor.businessName))
    .flatMap(p => {
      try { return [{ id: p.id, name: p.name, priceCents: moneyCents(p.price), category: p.category, vendorId: p.vendorId, merchant: storefrontBrandName(p.vendorId, p.vendor.proposalOnly) ?? p.vendor.businessName, proposalOnly: p.vendor.proposalOnly, servedHot: p.servedHot, priceConfirmed: p.priceConfirmed, stockRemaining: p.stockRemaining ?? null, variantLabel: p.variantLabel ?? null }]; }
      catch { return []; }
    });
}
export function validateBasket(value: unknown): BasketItem[] {
  if (!Array.isArray(value) || !value.length || value.length > 20) throw new CommerceError("Choose 1–20 products");
  const seen = new Set<string>();
  return value.map(item => {
    if (!item || typeof item.productId !== "string" || item.productId.length > 100 || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20 || seen.has(item.productId)) throw new CommerceError("Invalid basket quantities");
    seen.add(item.productId);
    return { productId: item.productId, quantity: item.quantity };
  });
}
export async function prepareQuote(userId: string, input: unknown, destination?: Place): Promise<CommerceQuote> {
  return prepareCommerceQuote(userId, input, destination, destination ? "MERCHANT_DELIVERY" : "MERCHANT_COLLECTION");
}
type CommerceIntakeScope = "MERCHANT_DELIVERY" | "MERCHANT_COLLECTION";
/** The private refresh scope is derived only from the signed fulfilment, never a request override. */
async function prepareCommerceQuote(userId: string, input: unknown, destination: Place | undefined, intakeScope: CommerceIntakeScope): Promise<CommerceQuote> {
  const basket = validateBasket(input);
  await assertCommerceServiceIntake(intakeScope);
  const catalogue = await eligibleCommerceProducts(basket.map((item) => item.productId));
  const selected = basket.map(item => {
    const product = catalogue.find(p => p.id === item.productId);
    if (!product) throw new CommerceError("A product is no longer available. Update your basket.");
    if (product.stockRemaining != null && product.stockRemaining < item.quantity) throw new CommerceError("A selected SKU has fewer units available than your basket. Reduce its quantity.");
    return { ...item, product };
  });
  const first = selected[0].product;
  if (selected.some(i => i.product.vendorId !== first.vendorId || commerceType(i.product.category) !== commerceType(first.category))) throw new CommerceError("Checkout supports one merchant and category at a time.");
  const items = selected.map(i => ({ productId: i.productId, quantity: i.quantity, name: i.product.name, unitCents: i.product.priceCents, ...(i.product.variantLabel ? { variantLabel: i.product.variantLabel } : {}) }));
  // Carried on the quote so confirmation and checkout act on the same facts the
  // customer was shown, rather than re-reading a row that may have changed.
  const proposalOnly = selected.some(i => i.product.proposalOnly);
  const servedHot = selected.some(i => i.product.servedHot);
  const indicativePricing = selected.some(i => !i.product.priceConfirmed);
  const totalCents = items.reduce((sum, item) => sum + item.quantity * item.unitCents, 0);
  if (totalCents > 10000000) throw new CommerceError("Basket exceeds checkout limit");
  if (destination) {
    const { validPlace, roadRoute, transportFare, testTransportMode } = await import("@/lib/transport");
    const vendor = await prisma.vendor.findUnique({where:{id:first.vendorId},include:{user:{select:{address:true}}}});
    const savedPickup = vendor?.user.address;
    if (!validPlace(savedPickup)) throw new CommerceError("This merchant has not configured a delivery pickup address.");
    const pickup = { address: savedPickup.address, lat: savedPickup.lat, lng: savedPickup.lng };
    // Said in words the customer can act on, rather than "could not price that basket".
    let testMode: boolean;
    try { testMode = testTransportMode(); }
    catch { throw new CommerceError("Delivery isn't available yet. Choose collection, or try again later."); }
    assertCommerceDeliveryArea(pickup, destination, testMode);
    const route = await roadRoute(pickup,destination);
    const deliveryCents = transportFare(route,"go","DELIVERY");
    await assertCommerceOperatingQuote(first.vendorId, totalCents + deliveryCents);
    return {id:randomUUID(),userId,expiresAt:Date.now()+600000,vendorId:first.vendorId,merchant:first.merchant,proposalOnly,servedHot,indicativePricing,type:commerceType(first.category)!,fulfillment:"delivery",pickup,dropoff:destination,route,deliveryCents,testMode,items,totalCents:totalCents+deliveryCents};
  }
  await assertCommerceOperatingQuote(first.vendorId, totalCents);
  return { id: randomUUID(), userId, expiresAt: Date.now() + 10 * 60 * 1000, vendorId: first.vendorId, merchant: first.merchant, proposalOnly, servedHot, indicativePricing, type: commerceType(first.category)!, fulfillment: "collection", testMode: paymentMode() !== "live", items, totalCents };
}
async function assertCommerceServiceIntake(scope: CommerceIntakeScope, tx?: Prisma.TransactionClient) {
  try { await assertServiceIntake([scope], tx ?? prisma); }
  catch (error) { if (error instanceof ServiceIntakeError) throw new CommerceError(error.message); throw error; }
}
/** A quote reserves neither capacity nor stock; confirmation rechecks under the merchant lock. */
async function assertCommerceOperatingQuote(vendorId: string, totalCents: number) {
  try {
    const state = await readMerchantOperatingState(vendorId, prisma, { totalCents });
    if (!state.evaluation.canAcceptNewOrders) throw new CommerceError(state.evaluation.reason || "This merchant cannot accept new orders right now.");
  } catch (error) { if (error instanceof MerchantOperatingError) throw new CommerceError(error.message); throw error; }
}
function assertCommerceDeliveryArea(pickup: unknown, dropoff: unknown, testMode: boolean) {
  try { assertTransportServiceArea({ pickup, dropoff, testMode }); }
  catch (error) { if (error instanceof ValidationError) throw new CommerceError(error.message); throw error; }
}
function quoteKey() {
  const key = process.env.NOAH_QUOTE_SECRET;
  if (!key || key.length < 32) throw new Error("Secure checkout is not configured");
  return key;
}
export function signQuote(quote: CommerceQuote) {
  const payload = Buffer.from(JSON.stringify(quote)).toString("base64url");
  return payload + "." + createHmac("sha256", quoteKey()).update(payload).digest("base64url");
}
export function verifyQuote(token: unknown, userId: string): CommerceQuote {
  if (typeof token !== "string" || token.length > 16000) throw new CommerceError("Invalid quote");
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) throw new CommerceError("Invalid quote");
  const expected = createHmac("sha256", quoteKey()).update(payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new CommerceError("Invalid quote");
  const quote = JSON.parse(Buffer.from(payload, "base64url").toString()) as CommerceQuote;
  if (quote.userId !== userId) throw new CommerceError("This quote belongs to another account");
  if (quote.expiresAt <= Date.now()) throw new CommerceError("Quote expired. Review your basket again.");
  return quote;
}
export async function confirmQuote(quote: CommerceQuote) {
  const id = "noah_" + quote.id;
  const ownedExisting = async () => {
    const row = await prisma.booking.findUnique({ where: { id } });
    if (row && row.userId !== quote.userId) throw new CommerceError("Order unavailable");
    if (row && ["CANCELLED", "COMPLETED"].includes(row.status)) throw new CommerceError("Order is closed");
    return row;
  };
  const existing = await ownedExisting();
  if (existing) return existing;
  try {
  // A pilot proposal has not agreed to supply anything, and a price its owner
  // has not confirmed is a guess: neither becomes an order, whatever a basket
  // or an old quote says. Every screen already says so; this is where it holds.
  if (quote.proposalOnly) throw new CommerceError(PILOT_PROPOSAL_NO_ORDERS);
  if (quote.indicativePricing) throw new CommerceError("This store hasn't confirmed one of these prices yet, so it can't be ordered. Remove it or try again later.");
  const fresh = await prepareCommerceQuote(quote.userId, quote.items, undefined, quote.fulfillment === "delivery" ? "MERCHANT_DELIVERY" : "MERCHANT_COLLECTION");
  if (Boolean(fresh.proposalOnly) !== Boolean(quote.proposalOnly) || Boolean(fresh.indicativePricing) !== Boolean(quote.indicativePricing) || (quote.fulfillment === "collection" && fresh.testMode !== quote.testMode) || fresh.vendorId !== quote.vendorId || fresh.type !== quote.type || JSON.stringify(fresh.items) !== JSON.stringify(quote.items) || fresh.totalCents + (quote.deliveryCents || 0) !== quote.totalCents) throw new CommerceError("Catalogue changed. Review the updated prices before ordering.");
  if (quote.fulfillment === "delivery") {
    const { validPlace, nearbyDrivers, testTransportMode } = await import("@/lib/transport");
    if (!validPlace(quote.pickup) || !validPlace(quote.dropoff) || quote.testMode !== testTransportMode()) throw new CommerceError("Request a new delivery quote.");
    const merchant = await prisma.vendor.findUnique({where:{id:quote.vendorId},include:{user:{select:{address:true}}}});
    const currentPickup = merchant?.user.address;
    if (!validPlace(currentPickup) || currentPickup.address !== quote.pickup.address || currentPickup.lat !== quote.pickup.lat || currentPickup.lng !== quote.pickup.lng) throw new CommerceError("Merchant pickup address changed. Request a new quote.");
    assertCommerceDeliveryArea(quote.pickup, quote.dropoff, quote.testMode === true);
    if (!(await nearbyDrivers(quote.pickup, undefined, quote.testMode)).length) throw new CommerceError("No nearby General is available for delivery. Try again shortly.");
  }
  } catch (error) {
    // A concurrent winner may consume the last stock after our initial lookup.
    // Its booking and stock commit together: recover that exact owned order
    // instead of falsely rejecting a confirmation which already succeeded.
    if (error instanceof CommerceError) {
      const winner = await ownedExisting();
      if (winner) return winner;
    }
    throw error;
  }
  // The signed quote ID is also the booking key: concurrent retries cannot create duplicate orders.
  // A checkout must never see a booking whose immutable basket failed to save.
  // Commit both together so a network/database failure can be safely retried.
  const booking = await prisma.$transaction(async tx => {
    const intakeScope = quote.fulfillment === "delivery" ? "MERCHANT_DELIVERY" : "MERCHANT_COLLECTION";
    // Shared GLOBAL→service locks precede business locks. Operator pauses hold
    // exclusive control-row locks, so admission and stopping cannot race.
    // Lock separately from assertion to preserve a concurrent owned winner.
    try { await lockServiceIntake([intakeScope], tx); }
    catch (error) { if (error instanceof ServiceIntakeError) throw new CommerceError(error.message); throw error; }
    // Merchant profile edits lock User then Vendor. Use that order for every
    // new commitment, including collection, and serialize capacity admission
    // before creating a booking. Never upgrade a shared Vendor lock: two
    // simultaneous confirmations could otherwise deadlock on that upgrade.
    const lockedOwners = await tx.$queryRaw<Array<{ id: string }>>`SELECT u."id" FROM "User" u JOIN "Vendor" v ON v."userId" = u."id" WHERE v."id" = ${quote.vendorId} FOR SHARE OF u`;
    await tx.$queryRaw`SELECT "id" FROM "Vendor" WHERE "id" = ${quote.vendorId} FOR UPDATE`;
    // Another confirmation may have won while we waited for this merchant.
    // Recover its exact owned obligation before testing pause/hours/capacity.
    const committed = await tx.booking.findUnique({ where: { id } });
    if (committed) {
      if (committed.userId !== quote.userId) throw new CommerceError("Order unavailable");
      if (["CANCELLED", "COMPLETED"].includes(committed.status)) throw new CommerceError("Order is closed");
      return committed;
    }
    await assertCommerceServiceIntake(intakeScope, tx);
    const currentMerchant = await tx.vendor.findUnique({ where: { id: quote.vendorId }, select: { userId: true, approvalStatus: true, proposalOnly: true, services: true } });
    if (!currentMerchant || currentMerchant.approvalStatus !== "APPROVED" || !pilotMerchantVisible(quote.vendorId)) throw new CommerceError("This merchant cannot accept this order right now. Review your basket or try again later.");
    if (!currentMerchant.services.includes(quote.type)) throw new CommerceError("The merchant no longer supports this product service. Review your basket again.");
    if (lockedOwners.length !== 1 || currentMerchant.userId !== lockedOwners[0].id) throw new CommerceError("Merchant account changed. Review a new quote before ordering.");
    if (currentMerchant.proposalOnly) throw new CommerceError(PILOT_PROPOSAL_NO_ORDERS);
    try { await assertMerchantOperatingAdmission(quote.vendorId, tx, { totalCents: quote.totalCents, lock: false }); }
    catch (error) { if (error instanceof MerchantOperatingError) throw new CommerceError(error.message); throw error; }
    if (quote.fulfillment === "delivery") {
      // The User share lock holds the merchant's pickup stable through commit.
      const { validPlace } = await import("@/lib/transport");
      const merchant = await tx.vendor.findUnique({ where: { id: quote.vendorId }, include: { user: { select: { address: true } } } });
      const pickup = merchant?.user.address;
      if (!validPlace(pickup) || !validPlace(quote.pickup) || pickup.address !== quote.pickup.address || pickup.lat !== quote.pickup.lat || pickup.lng !== quote.pickup.lng) throw new CommerceError("Merchant pickup address changed. Request a new quote.");
      assertCommerceDeliveryArea(pickup, quote.dropoff, quote.testMode === true);
    }
    const booking = await tx.booking.upsert({
      where: { id }, update: {}, create: {
        id, userId: quote.userId, type: quote.type, total: quote.totalCents / 100, totalCents: quote.totalCents, currency: "zar",
        vendorId:quote.vendorId,fulfillment:quote.fulfillment,merchantStatus:"AWAITING_PAYMENT",dispatchReady:false,otpCode:generateOtp(6),pickupCode:quote.fulfillment==="delivery"?generateOtp(6):null,
        pickup: quote.pickup || { address: quote.merchant, fulfillment: "collection" },dropoff:quote.dropoff,
        aiAgentLog: { source: "noah-commerce", vendorId: quote.vendorId, fulfillment: quote.fulfillment, transportCents:quote.deliveryCents||0, route:quote.route||null, testMode:quote.testMode||false, quoteId: quote.id, items: quote.items, totalCents: quote.totalCents, approvedAt: new Date().toISOString() },
      },
    });
    if (booking.userId !== quote.userId) throw new CommerceError("Order unavailable");
    if (["CANCELLED", "COMPLETED"].includes(booking.status)) throw new CommerceError("Order is closed");
    // Service-area configuration can change independently of database locks.
    // Retain the final guard after persistence starts, before stock/snapshots.
    if (quote.fulfillment === "delivery") assertCommerceDeliveryArea(quote.pickup, quote.dropoff, quote.testMode === true);
    try { await reserveInventory(id, quote.items, tx, { vendorId: quote.vendorId, type: quote.type }); }
    catch (error) { if (error instanceof InventoryError) throw new CommerceError(error.message); throw error; }
    // Immutable snapshot of what was approved. skipDuplicates makes a concurrent
    // retry a no-op rather than a doubled order. Nothing updates these rows later,
    // so a later price or name change cannot rewrite what the customer agreed to.
    await tx.orderLine.createMany({
      data: quote.items.map((item, index) => ({
        id: `${id}:line:${index}`,
        bookingId: id,
        productId: item.productId,
        vendorId: quote.vendorId,
        nameSnapshot: item.name,
        categorySnapshot: quote.type,
        variantSnapshot: item.variantLabel || null,
        unitCents: item.unitCents,
        quantity: item.quantity,
        lineTotalCents: item.unitCents * item.quantity,
      })),
      skipDuplicates: true,
    });
    await recordBookingEvent({
      bookingId: id, event: "CREATED", actorType: "CUSTOMER", actorId: quote.userId,
      nextState: "PENDING", idempotencyKey: "created",
      metadata: { source: "noah-commerce", fulfillment: quote.fulfillment, vendorId: quote.vendorId, totalCents: quote.totalCents, quoteId: quote.id },
    }, tx);
    return booking;
  }).catch(async (error: unknown) => {
    // Prisma can emulate an upsert with SELECT then INSERT (notably with an
    // empty update). PostgreSQL then rejects a concurrent loser with P2002.
    // The winner committed both the booking and immutable lines atomically;
    // recover that exact order instead of misreporting a failed confirmation.
    if (error instanceof CommerceError || error && typeof error === "object" && "code" in error && error.code === "P2002") {
      const winner = await prisma.booking.findUnique({ where: { id } });
      if (winner) {
        if (winner.userId !== quote.userId) throw new CommerceError("Order unavailable");
        if (["CANCELLED", "COMPLETED"].includes(winner.status)) throw new CommerceError("Order is closed");
        return winner;
      }
    }
    throw error;
  });




  return booking;
}


