import { CASH_FRESHSTOP_VENDOR } from "@/lib/cash-rehearsal";
import { type CheckoutSpendLimit, verifyCheckoutSpend } from "./checkout-spend-limit";
import { Prisma } from "@prisma/client";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Place, RoadRoute } from "@/lib/transport";
import { paymentMode } from "@/lib/env";
import { generateOtp } from "@/lib/otp";
import { prisma } from "@/lib/prisma";
import { recordBookingEvent } from "@/lib/booking-events";
import { PILOT_PROPOSAL_NO_ORDERS } from "@/lib/pilot-proposal";
import { storefrontBrandName } from "@/lib/storefront-identity";
import { pilotMerchantVisible, pilotMerchantWhere } from "@/lib/pilot-merchant-scope";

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
  stockRemaining?: number | null;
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
};
 type BasketItem = { productId: string; quantity: number };
export type CommerceQuote = { id: string; userId: string; expiresAt: number; vendorId: string; merchant: string; proposalOnly?: boolean; servedHot?: boolean; indicativePricing?: boolean; type: "GROCERY" | "BEAUTY" | "FASHION"; fulfillment: "collection" | "delivery"; pickup?: Place; dropoff?: Place; route?: RoadRoute; deliveryCents?: number; testMode?: boolean; items: Array<BasketItem & { name: string; unitCents: number }>; totalCents: number; spendLimit?:CheckoutSpendLimit };
const categories: Record<string, CommerceQuote["type"]> = { grocery: "GROCERY", groceries: "GROCERY", food: "GROCERY", beauty: "BEAUTY", fashion: "FASHION" };
export function commerceType(category: string) { return categories[category.trim().toLowerCase()]; }
 function moneyCents(price: number) {
  const cents = Math.round(price * 100);
  if (!Number.isFinite(price) || !Number.isSafeInteger(cents) || cents < 50 || cents > 10000000) throw new Error("Invalid catalogue price");
  return cents;
}
export async function commerceCatalogue(options: {countedStock?:boolean} = {}): Promise<CommerceProduct[]> {
  const rows=await eligibleCommerceProducts();
  if(!options.countedStock||!rows.length)return rows;
  // The pilot inventory migration is not present in every deployed branch.
  // Never infer a quantity from available=true; legacy databases fail closed.
  try{
    const ids=rows.map(p=>p.id);
    const counts=await prisma.$queryRaw<Array<{id:string;stockRemaining:number|null}>>(Prisma.sql`
      SELECT id,"stockRemaining" FROM "Product" WHERE id IN (${Prisma.join(ids)})
    `);
    const byId=new Map(counts.map(c=>[c.id,c.stockRemaining]));
    return rows.map(r=>({...r,stockRemaining:byId.get(r.id)??null}));
  }catch{return rows;}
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
      try { return [{ id: p.id, name: p.name, priceCents: moneyCents(p.price), category: p.category, vendorId: p.vendorId, merchant: storefrontBrandName(p.vendorId, p.vendor.proposalOnly) ?? p.vendor.businessName, proposalOnly: p.vendor.proposalOnly, servedHot: p.servedHot, priceConfirmed: p.priceConfirmed }]; }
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
export async function prepareQuote(userId: string, input: unknown, destination?: Place, spendLimit?: CheckoutSpendLimit): Promise<CommerceQuote> {
  const basket = validateBasket(input);
  const catalogue = await eligibleCommerceProducts(basket.map((item) => item.productId));
  const selected = basket.map(item => {
    const product = catalogue.find(p => p.id === item.productId);
    if (!product) throw new CommerceError("A product is no longer available. Update your basket.");
    return { ...item, product };
  });
  const first = selected[0].product;
  if (selected.some(i => i.product.vendorId !== first.vendorId || commerceType(i.product.category) !== commerceType(first.category))) throw new CommerceError("Checkout supports one merchant and category at a time.");
  if (first.vendorId === CASH_FRESHSTOP_VENDOR && !first.proposalOnly) {
    // A legacy available=true flag is not a counted shelf quantity.
    // confirmQuote calls prepareQuote again before writing the order.
    const counts = await prisma.$queryRaw<Array<{id:string;stockRemaining:number|null}>>(Prisma.sql`
      SELECT id, "stockRemaining" FROM "Product"
      WHERE "vendorId" = ${first.vendorId} AND id IN (${Prisma.join(basket.map(item => item.productId))})
    `);
    const counted = new Map(counts.map(row => [row.id,row.stockRemaining]));
    if (basket.some(item => counted.get(item.productId) == null)) {
      throw new CommerceError("FreshStop has not confirmed the stock count for an item. Review your basket.");
    }
    if (basket.some(item => (counted.get(item.productId) ?? 0) < item.quantity)) {
      throw new CommerceError("FreshStop no longer has the requested quantity. Review your basket.");
    }
  }
  const items = selected.map(i => ({ productId: i.productId, quantity: i.quantity, name: i.product.name, unitCents: i.product.priceCents }));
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
    const route = await roadRoute(pickup,destination);
    const deliveryCents = transportFare(route,"go","DELIVERY");
    verifyCheckoutSpend(spendLimit,totalCents,totalCents+deliveryCents);
    return {spendLimit,id:randomUUID(),userId,expiresAt:Date.now()+600000,vendorId:first.vendorId,merchant:first.merchant,proposalOnly,servedHot,indicativePricing,type:commerceType(first.category)!,fulfillment:"delivery",pickup,dropoff:destination,route,deliveryCents,testMode,items,totalCents:totalCents+deliveryCents};
  }
  verifyCheckoutSpend(spendLimit,totalCents,totalCents);
  return { spendLimit, id: randomUUID(), userId, expiresAt: Date.now() + 10 * 60 * 1000, vendorId: first.vendorId, merchant: first.merchant, proposalOnly, servedHot, indicativePricing, type: commerceType(first.category)!, fulfillment: "collection", testMode: paymentMode() !== "live", items, totalCents };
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
  verifyCheckoutSpend(quote.spendLimit,quote.items.reduce((sum,line)=>sum+line.unitCents*line.quantity,0),quote.totalCents);
  const id = "noah_" + quote.id;
  const existing = await prisma.booking.findUnique({ where: { id } });
  if (existing) {
    if (existing.userId !== quote.userId) throw new CommerceError("Order unavailable");
    if (["CANCELLED", "COMPLETED"].includes(existing.status)) throw new CommerceError("Order is closed");
    return existing;
  }
  // A pilot proposal has not agreed to supply anything, and a price its owner
  // has not confirmed is a guess: neither becomes an order, whatever a basket
  // or an old quote says. Every screen already says so; this is where it holds.
  if (quote.proposalOnly) throw new CommerceError(PILOT_PROPOSAL_NO_ORDERS);
  if (quote.indicativePricing) throw new CommerceError("This store hasn't confirmed one of these prices yet, so it can't be ordered. Remove it or try again later.");
  const fresh = await prepareQuote(quote.userId, quote.items);
  if (Boolean(fresh.proposalOnly) !== Boolean(quote.proposalOnly) || Boolean(fresh.indicativePricing) !== Boolean(quote.indicativePricing) || (quote.fulfillment === "collection" && fresh.testMode !== quote.testMode) || fresh.vendorId !== quote.vendorId || fresh.type !== quote.type || JSON.stringify(fresh.items) !== JSON.stringify(quote.items) || fresh.totalCents + (quote.deliveryCents || 0) !== quote.totalCents) throw new CommerceError("Catalogue changed. Review the updated prices before ordering.");
  if (quote.fulfillment === "delivery") {
    const { validPlace, nearbyDrivers, testTransportMode } = await import("@/lib/transport");
    if (!validPlace(quote.pickup) || !validPlace(quote.dropoff) || quote.testMode !== testTransportMode()) throw new CommerceError("Request a new delivery quote.");
    const merchant = await prisma.vendor.findUnique({where:{id:quote.vendorId},include:{user:{select:{address:true}}}});
    const currentPickup = merchant?.user.address;
    if (!validPlace(currentPickup) || currentPickup.address !== quote.pickup.address || currentPickup.lat !== quote.pickup.lat || currentPickup.lng !== quote.pickup.lng) throw new CommerceError("Merchant pickup address changed. Request a new quote.");
    if (!(await nearbyDrivers(quote.pickup)).length) throw new CommerceError("No nearby General is available for delivery. Try again shortly.");
  }
  // The signed quote ID is also the booking key: concurrent retries cannot create duplicate orders.
  // A checkout must never see a booking whose immutable basket failed to save.
  // Commit both together so a network/database failure can be safely retried.
  const booking = await prisma.$transaction(async tx => {
    const booking = await tx.booking.upsert({
      where: { id }, update: {}, create: {
        id, userId: quote.userId, type: quote.type, total: quote.totalCents / 100, totalCents: quote.totalCents, currency: "zar",
        vendorId:quote.vendorId,fulfillment:quote.fulfillment,merchantStatus:"AWAITING_PAYMENT",dispatchReady:false,otpCode:quote.fulfillment==="delivery"?generateOtp(6):null,pickupCode:quote.fulfillment==="delivery"?generateOtp(6):null,
        pickup: quote.pickup || { address: quote.merchant, fulfillment: "collection" },dropoff:quote.dropoff,
        aiAgentLog: { source: "noah-commerce", vendorId: quote.vendorId, fulfillment: quote.fulfillment, transportCents:quote.deliveryCents||0, route:quote.route||null, testMode:quote.testMode||false, quoteId: quote.id, items: quote.items, totalCents: quote.totalCents, approvedAt: new Date().toISOString() },
      },
    });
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
        unitCents: item.unitCents,
        quantity: item.quantity,
        lineTotalCents: item.unitCents * item.quantity,
      })),
      skipDuplicates: true,
    });
    return booking;
  }).catch(async (error: unknown) => {
    // Prisma can emulate an upsert with SELECT then INSERT (notably with an
    // empty update). PostgreSQL then rejects a concurrent loser with P2002.
    // The winner committed both the booking and immutable lines atomically;
    // recover that exact order instead of misreporting a failed confirmation.
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      const winner = await prisma.booking.findUnique({ where: { id } });
      if (winner) {
        if (winner.userId !== quote.userId) throw new CommerceError("Order unavailable");
        if (["CANCELLED", "COMPLETED"].includes(winner.status)) throw new CommerceError("Order is closed");
        return winner;
      }
    }
    throw error;
  });

  await recordBookingEvent({
    bookingId: id,
    event: "CREATED",
    actorType: "CUSTOMER",
    actorId: quote.userId,
    nextState: "PENDING",
    metadata: { source: "noah-commerce", fulfillment: quote.fulfillment, vendorId: quote.vendorId, totalCents: quote.totalCents, quoteId: quote.id },
  });


  return booking;
}


