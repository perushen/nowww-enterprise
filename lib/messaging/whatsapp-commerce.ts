import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { commerceType, commerceSelection, prepareQuote, signQuote, verifyQuote, confirmQuote, CommerceError, type CommerceQuote } from "@/lib/agent-commerce";
import { recentReviews, type ReviewItem } from "@/lib/noah-review";
import { linkedUserId } from "@/lib/messaging/whatsapp-link";
import { whatsappPaymentLink } from "@/lib/messaging/whatsapp-payment";
import { prepareWhatsAppReceipt, activateWhatsAppReceipt } from "@/lib/messaging/whatsapp-receipts";
import { findPlace, nameOfPlace } from "@/lib/geocode-server";
import { hasPayments, paymentMode } from "@/lib/env";
import { formatZar } from "@/lib/utils";
import type { Place } from "@/lib/transport";
import type { InboundMessage } from "@/lib/messaging/whatsapp-inbound";
import { readCart, writeCart } from "@/lib/commerce-cart";

export type WhatsAppCheckout = {
  cartVersion?: number;
  phase: "merchant" | "fulfillment" | "address" | "address-confirm" | "quoted" | "payment";
  items: ReviewItem[]; reviewHash: string; userId: string; touchedAt: number;
  candidate?: Place; quoteToken?: string; bookingId?: string;
};
type Thread = { userId: string | null; linkedAt: Date | null; flow?: unknown; flowAt?: Date | null } | null;
const command = /^(basket|clear basket|checkout|add\s*\d+|set\s*\d+|remove\s*\d+|merchant\s*\d+|collection|delivery|pay|payment status|paid)[\s!.?]*$/i;
const edit = /^(add|set|remove)\s*(\d+)(?:\s+(?:to\s+)?(\d+))?[\s!.?]*$/i;
const yes = /^(yes|confirm|confirm address|confirm order|yebo|ja|ok|okay)[\s!.?]*$/i;
const cancel = /^(cancel|no|stop)[\s!.?]*$/i;
export function whatsappCommerceCommand(text: string) { return command.test(text.trim()) || edit.test(text.trim()); }

/** Dependencies expose real boundaries: identity, signed quote and provider checkout stay server-side. */
const defaults = {
  cart: readCart, writeCart,
  selection: commerceSelection, quote: prepareQuote, sign: signQuote, verify: verifyQuote, confirm: confirmQuote,
  payment: whatsappPaymentLink, receipt: prepareWhatsAppReceipt, activate: activateWhatsAppReceipt,
  findPlace, nameOfPlace, configured: hasPayments, mode: paymentMode,
  save: async (phone: string, flow: object) => { await prisma.whatsAppThread.update({ where: { phone }, data: { flow: JSON.parse(JSON.stringify(flow)) as Prisma.InputJsonObject, flowAt: new Date() } }); },
  booking: async (id: string) => prisma.booking.findUnique({ where: { id } }),
};
export async function whatsappCommerceTurn(input: { message: InboundMessage; thread: Thread; site: string }, overrides: Partial<typeof defaults> = {}) {
  const deps = { ...defaults, ...overrides };
  const { message, thread, site } = input;
  const text = message.text.trim();
  const flow = thread?.flow as { kind?: string; checkout?: WhatsAppCheckout; reviews?: unknown } | null;
  const active = flow?.kind === "noah" ? flow.checkout : undefined;
  const addressTurn = active?.phase === "address" || active?.phase === "address-confirm";
  if (!whatsappCommerceCommand(text) && !(active && (yes.test(text) || cancel.test(text))) && !addressTurn) return { handled: false as const };
  const reply = (text: string, acted = false) => ({ handled: true as const, text, acted, ...(userId ? { ownerUserId: userId } : {}) });
  const userId = linkedUserId(thread);
  if (!userId) return reply(`First link your signed-in nowww account: ${site}/whatsapp. Send the LINK code here, then reply CHECKOUT. A phone-number match alone cannot authorise an order.`);
  if (active && active.userId !== userId) return reply("Your account link changed. Ask Noah for a fresh selection before checkout.");
  let checkout = active;
  const save = async (next: WhatsAppCheckout | undefined) => {
    const data = { ...flow, kind: "noah" } as Record<string, unknown>;
    if (next) data.checkout = { ...next, touchedAt: Date.now() }; else delete data.checkout;
    await deps.save(message.from, data);
    checkout = next;
  };
  try {
    if (checkout?.bookingId && (text.match(/^(pay|payment status|paid)$/i) || yes.test(text))) {
      const booking = await deps.booking(checkout.bookingId);
      if (!booking || booking.userId !== userId) return reply("This order is unavailable for your linked account.");
      if (booking.status === "CANCELLED" || booking.paymentStatus === "REFUNDED") return reply(`This order is closed. Check ${site}/orders.`);
      if (booking.paymentStatus === "PAID") {
        await deps.activate(booking.id);
        await save(undefined);
        return reply(`Payment confirmed by the provider. Track your order: ${site}/track/${encodeURIComponent(booking.id)}${deps.mode() === "test" ? "\nThis is a test payment; no real money was taken." : ""}`);
      }
      if (!/^pay$/i.test(text)) return reply("Payment has not been confirmed by the provider yet. Reply PAY to reopen the same secure payment link, or PAYMENT STATUS to check again.");
      return await pay(checkout);
    }
    if (cancel.test(text) && checkout) {
      if (checkout.bookingId) return reply(`The confirmed order still exists. Review or cancel it in Orders: ${site}/orders. I have not cancelled or refunded it here.`);
      await save(undefined);
      return reply("Checkout stopped. Nothing was ordered or charged.");
    }
    if (checkout?.phase === "quoted" && yes.test(text)) {
      if (!deps.configured()) return reply("Payments are not available yet. Nothing was ordered or charged.");
      // Re-read the account link immediately before crossing the order-write boundary.
      const latest = await prisma.whatsAppThread.findUnique({ where: { phone: message.from } });
      if (linkedUserId(latest) !== userId) return reply("Your account link changed. Link your account again before confirming.");
      const quote = deps.verify(checkout.quoteToken, userId);
      const booking = await deps.confirm(quote);
      // Persist the deterministic booking ID before creating/retrying a provider session.
      await save({ ...checkout, phase: "payment", bookingId: booking.id });
      return await pay(checkout!);
    }
    if (checkout && Date.now() - checkout.touchedAt > 30 * 60_000 && !checkout.bookingId) {
      await save(undefined);
      return reply("Your checkout draft expired. Ask Noah for a fresh selection.");
    }
    let shared = await deps.cart(userId);
    if (/^clear basket$/i.test(text)) {
      if (checkout?.bookingId) return reply(`A confirmed order still exists. Review it in Orders: ${site}/orders. Clearing a basket cannot cancel or refund it.`);
      await deps.writeCart(userId, shared.version, [], { reset: true });
      await save(undefined);
      return reply("Your shared basket is empty. Ask Noah for a new selection.");
    }
    if (addressTurn) {
      if (/^collection$/i.test(text)) return await quoteNow(checkout!.items);
      if (checkout!.phase === "address-confirm" && yes.test(text) && checkout!.candidate) return await quoteNow(checkout!.items, checkout!.candidate);
      const pinAddress = message.location ? await deps.nameOfPlace(message.location.lat, message.location.lng) : null;
      const place = message.location ? pinAddress ? { address: pinAddress, lat: message.location.lat, lng: message.location.lng } : null : await deps.findPlace(text);
      if (!place) return reply("I couldn't locate that delivery address. Send a WhatsApp location pin or a more specific street address, or reply COLLECTION.");
      await save({ ...checkout!, phase: "address-confirm", candidate: place, quoteToken: undefined });
      return reply(`Deliver to ${place.address}? Reply CONFIRM ADDRESS to calculate the full total, send another address to change it, or CANCEL. Nothing is ordered yet.`);
    }
    const reviews = recentReviews(flow?.reviews);
    const review = reviews.find(r => r.hash === shared.sourceHash) ?? reviews.at(-1) ?? (shared.items.length ? { hash: shared.sourceHash ?? "cart", items: shared.items, constraints: shared.constraints } : undefined);
    if (!review) return reply("Ask Noah what you need first — for example, bread and milk. Only available merchants with confirmed prices can take orders.");
    const optionItems = [...new Map([...review.items, ...shared.items].map(i => [i.productId, i])).values()];
    const catalogue = await deps.selection(optionItems.map(i => i.productId));
    const products = optionItems.map(i => catalogue.find(p => p.id === i.productId)).filter(p => p && !p.proposalOnly);
    let items = shared.items.length || shared.sourceHash ? optionItems.map(i => ({ productId: i.productId, quantity: shared.items.find(line => line.productId === i.productId)?.quantity ?? 0 })) : review.items.map(i => ({ ...i }));
    if (checkout && checkout.cartVersion === shared.version && checkout.phase !== "merchant" && !/^basket$/i.test(text) && !edit.test(text)) items = checkout.items.map(i => ({ ...i }));
    if (checkout?.bookingId && !/^basket$/i.test(text)) return reply(`You already confirmed an order. Reply PAY or PAYMENT STATUS, or review it at ${site}/orders before starting another checkout.`);
    const change = edit.exec(text);
    if (change) {
      const product = products[Number(change[2]) - 1];
      const quantity = change[1].toLowerCase() === "remove" ? 0 : Number(change[3] ?? 1);
      if (!product || !Number.isInteger(quantity) || quantity < 0 || quantity > 20) return reply("Use the item number from BASKET and a quantity from 0 to 20: ADD 1, SET 1 TO 3, or REMOVE 1.");
      const existingItem = items.find(i => i.productId === product.id);
      if (existingItem) items = items.map(i => i.productId === product.id ? { ...i, quantity } : i);
      else items.push({ productId: product.id, quantity });
      shared = await deps.writeCart(userId, checkout?.cartVersion ?? shared.version, items.filter(i => i.quantity > 0), { constraints: review.constraints, sourceHash: review.hash });
      await save({ phase: "fulfillment", items, cartVersion: shared.version, reviewHash: review.hash, userId, touchedAt: Date.now() });
    }
    if (/^basket$/i.test(text) || change) {
      if (!change) await save({ phase: "fulfillment", items, cartVersion: shared.version, reviewHash: review.hash, userId, touchedAt: Date.now() });
      return reply(["Your basket (current catalogue prices):", ...products.map((p, i) => `${i + 1}. ${p!.name} — ${formatZar(p!.priceCents / 100)} each · qty ${items.find(item => item.productId === p!.id)?.quantity ?? 0} · ${p!.merchant}${p!.priceConfirmed ? "" : " (price not confirmed; cannot checkout)"}`), "Reply ADD 1, SET 1 TO 3, REMOVE 1, then CHECKOUT. Each merchant and product category has a separate checkout."].join("\n"));
    }
    const selected = items.filter(i => i.quantity > 0);
    if (!selected.length) return reply("Your basket is empty. Reply BASKET, then ADD an item number before CHECKOUT.");
    if (!shared.items.length && !shared.sourceHash) {
      shared = await deps.writeCart(userId, checkout?.cartVersion ?? shared.version, selected, { constraints: review.constraints, sourceHash: review.hash });
      if (checkout) checkout = { ...checkout, cartVersion: shared.version };
    }
    if (checkout?.cartVersion !== undefined && checkout.cartVersion !== shared.version) throw new CommerceError("Your basket changed on another screen or channel. Reply BASKET to review the current items before continuing.");
    // Missing products must not silently disappear from a confirmed basket.
    if (selected.some(i => !products.some(p => p!.id === i.productId))) return reply("A selected item is no longer available. Ask Noah for a fresh selection.");
    const groups = [...new Set(selected.map(i => { const p = products.find(p => p!.id === i.productId)!; return `${p.vendorId}:${commerceType(p.category)}`; }))];
    const merchant = /^merchant\s*(\d+)[\s!.?]*$/i.exec(text);
    if (groups.length > 1 && !merchant) {
      await save({ phase: "merchant", items, cartVersion: shared.version, reviewHash: review.hash, userId, touchedAt: Date.now() });
      return reply(["Choose one merchant/category for this order:", ...groups.map((key, i) => { const p = products.find(p => `${p!.vendorId}:${commerceType(p!.category)}` === key)!; return `${i + 1}. ${p.merchant} · ${p.category}`; }), "Reply MERCHANT 1 (or another number). Other merchants need separate orders."].join("\n"));
    }
    if (merchant) {
      if (checkout?.phase !== "merchant" || !groups[Number(merchant[1]) - 1]) return reply("Reply CHECKOUT to see the merchant choices first.");
      const group = groups[Number(merchant[1]) - 1];
      items = items.filter(i => products.some(p => p!.id === i.productId && `${p!.vendorId}:${commerceType(p!.category)}` === group));
    }
    if (selected.length > 20 && !merchant) return reply("Checkout supports up to 20 products at a time. Use BASKET and REMOVE item numbers to reduce this order.");
    if (/^collection$/i.test(text)) return await quoteNow(items);
    if (/^delivery$/i.test(text)) {
      await save({ phase: "address", items, cartVersion: shared.version, reviewHash: review.hash, userId, touchedAt: Date.now() });
      return reply("Send your delivery address or a WhatsApp location pin. I'll ask you to confirm the address, then show the delivery fee and full total. Reply COLLECTION or CANCEL to change course.");
    }
    await save({ phase: "fulfillment", items, cartVersion: shared.version, reviewHash: review.hash, userId, touchedAt: Date.now() });
    return reply("Would you like COLLECTION or DELIVERY? Nothing is ordered until you review the full total and reply CONFIRM ORDER.");

    async function quoteNow(items: ReviewItem[], destination?: Place) {
      // Address turns use the current canonical version, while stale pending turns fail closed.
      const current = await deps.cart(userId!);
      if (checkout?.cartVersion !== undefined && checkout.cartVersion !== current.version) throw new CommerceError("Your basket changed on another screen or channel. Reply BASKET and review it again.");
      const quote = await deps.quote(userId!, items.filter(i => i.quantity > 0), destination, current.version);
      if (quote.proposalOnly || quote.indicativePricing) throw new CommerceError("This merchant or its prices are not confirmed for orders yet. Nothing was ordered.");
      const token = deps.sign(quote);
      const reviewHash = checkout?.reviewHash ?? recentReviews(flow?.reviews).at(-1)?.hash ?? "";
      await save({ phase: "quoted", items, cartVersion: current.version, reviewHash, userId: userId!, touchedAt: Date.now(), quoteToken: token });
      return reply(formatWhatsAppQuote(quote));
    }
    async function pay(state: WhatsAppCheckout) {
      const linked = await prisma.whatsAppThread.findUnique({ where: { phone: message.from } });
      if (linkedUserId(linked) !== userId) return reply("Your account link changed. Link your account again before opening payment.");
      // The customer started this service window. Never extend it from a webhook.
      await deps.receipt({ bookingId: state.bookingId!, userId: userId!, phone: message.from, timestamp: message.timestamp, testMode: deps.mode() === "test" });
      const result = await deps.payment(userId!, state.bookingId!);
      if (result.paid) { await deps.activate(state.bookingId!); return reply(`Payment already confirmed. Track your order: ${site}/track/${encodeURIComponent(state.bookingId!)}`, true); }
      return reply(`${result.testMode ? "TEST CHECKOUT — no real money will be taken.\n" : ""}Your order is confirmed, awaiting payment. Pay securely here: ${result.url}\nCard details stay on the payment provider's page. I'll confirm the provider's result here while this WhatsApp service window remains open. Reply PAY to reopen this order's link or PAYMENT STATUS to check it.`, true);
    }
  } catch (error) {
    // Known commerce messages are written for customers; infrastructure/provider details are private.
    return reply(error instanceof CommerceError ? error.message : checkout?.bookingId ? `The payment link could not open. Your confirmed order is saved; reply PAY to retry the same order, or check ${site}/orders. Do not start another order to retry payment.` : "Checkout could not complete. Nothing was charged. Please try again in a moment.");
  }
}

export function formatWhatsAppQuote(quote: CommerceQuote) {
  return [`${quote.testMode ? "TEST ORDER — no real payment.\n" : ""}${quote.merchant} · ${quote.fulfillment}`, ...quote.items.map(i => `${i.quantity} × ${i.name} — ${formatZar(i.quantity * i.unitCents / 100)}`), ...(quote.dropoff ? [`Deliver to: ${quote.dropoff.address}`, `Delivery: ${formatZar((quote.deliveryCents ?? 0) / 100)}`] : []), `Total: ${formatZar(quote.totalCents / 100)}`, "Quote expires in 10 minutes. Reply CONFIRM ORDER to place this order and get a secure payment link, or CANCEL. No card is charged by a chat reply."].join("\n");
}
