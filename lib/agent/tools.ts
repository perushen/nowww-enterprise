import { prisma } from "@/lib/prisma";
import { commerceCatalogue, prepareQuote, signQuote } from "@/lib/agent-commerce";
import { CATEGORIES, actorRoleForBooking, mayRaiseAgainst, openCase, SAFETY_NOTICE } from "@/lib/support";
import { recordBookingEvent } from "@/lib/booking-events";
import { rewardBalance } from "@/lib/rewards/ledger";
import { applyCreditToBooking, creditCeilingFor } from "@/lib/rewards/redemption";
import { rewardsConfig } from "@/lib/rewards/config";
import {
  asObject, fail, ok, oneOf, optionalInteger, optionalString, rejectUnknown, requireString,
  type Registry, type ToolDefinition,
} from "@/lib/agent/contract";
import type { SupportCategory } from "@prisma/client";

/**
 * The tools Noah is allowed to use.
 *
 * Each one is deliberately narrow, and each one states what it does not know. An
 * agent that answers confidently about availability it cannot see is worse than
 * one that says it cannot see it: the customer acts on the confident answer.
 *
 * Nothing here can create an order, take a payment, dispatch a General, approve
 * anybody, or change an order's state. Those are the customer's decisions and the
 * operator's decisions, and they happen through the ordinary flows where a person
 * presses the button.
 *
 * There is deliberately no tool for sending a chat message. An agent writing to a
 * driver in the customer's name puts words in someone's mouth during the one
 * conversation where being misunderstood has physical consequences.
 */

const define = <A, D>(tool: ToolDefinition<A, D>) => tool as unknown as ToolDefinition<unknown, unknown>;

/** Only what the catalogue actually knows, with its limits stated. */
const searchCatalogue = define({
  name: "search_catalogue",
  description:
    "Search approved merchants' products by words from the customer's request. Returns real products with server prices only.",
  allowedRoles: ["ANONYMOUS", "USER", "VENDOR", "DRIVER", "ADMIN"],
  readOnly: true,
  discloses: ["PUBLIC_CATALOGUE", "SERVER_PRICING"],
  args: {
    query: "Words to match against product and merchant names.",
    limit: "How many products to return, 1 to 20. Defaults to 8.",
  },
  parse: (raw) => {
    const source = asObject(raw);
    rejectUnknown(source, ["query", "limit"]);
    return { query: requireString(source, "query", 200), limit: optionalInteger(source, "limit", 1, 20) ?? 8 };
  },
  run: async ({ query, limit }) => {
    // The same eligibility filter the checkout uses: an unapproved merchant is
    // invisible here for exactly the same reason it cannot be paid.
    const catalogue = await commerceCatalogue();
    const words = query.toLowerCase().split(/\s+/).filter((word) => word.length > 2);
    const scored = catalogue
      .map((product) => {
        const haystack = `${product.name} ${product.merchant} ${product.category}`.toLowerCase();
        return { product, score: words.filter((word) => haystack.includes(word)).length };
      })
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return ok({
      products: scored.map(({ product }) => ({
        productId: product.id,
        name: product.name,
        merchant: product.merchant,
        priceCents: product.priceCents,
        category: product.category,
        // Stated rather than assumed, because a customer acts on it.
        priceConfirmed: product.priceConfirmed,
        proposalOnly: product.proposalOnly,
        servedHot: product.servedHot,
        stockRemaining: product.stockRemaining ?? null,
        dietaryEvidence: product.dietaryEvidence ?? null,
      })),
      /**
       * What this tool cannot tell you. Said on every response so an answer built
       * from it cannot imply knowledge the platform does not have.
       */
      limits: [
        "A null stock count is untracked inventory. Counted units are reserved only after explicit order confirmation.",
        "Dietary claims require current product-specific dietaryEvidence. Names are not certification or medical suitability.",
        "A product marked priceConfirmed false has a price nobody at the merchant has confirmed.",
        "A merchant marked proposalOnly has not agreed to supply anything and cannot take a payment.",
      ],
    });
  },
});

/** A signed quote, which is the only way a price becomes real. */
const quoteBasket = define({
  name: "prepare_basket_quote",
  description:
    "Price a basket of products from one merchant for collection. Returns a signed, time-limited quote the customer must confirm themselves.",
  allowedRoles: ["USER", "ADMIN"],
  readOnly: true,
  discloses: ["PUBLIC_CATALOGUE", "SERVER_PRICING"],
  args: { items: "A list of { productId, quantity } from search_catalogue, 1 to 20 items, one merchant." },
  parse: (raw) => {
    const source = asObject(raw);
    rejectUnknown(source, ["items"]);
    if (!Array.isArray(source.items)) throw new Error("items is required");
    return { items: source.items };
  },
  run: async ({ items }, { identity }) => {
    if (!identity) return fail("Sign in to price a basket.", 401);
    try {
      // Prices come from our own rows and the quote is HMAC-signed and expiring.
      // The agent cannot alter a total: it can only ask for one to be computed.
      const { readCart } = await import("@/lib/commerce-cart");
      const cart = await readCart(identity.userId);
      const quote = await prepareQuote(identity.userId, items, undefined, cart.version);
      return ok({
        token: signQuote(quote),
        merchant: quote.merchant,
        totalCents: quote.totalCents,
        expiresAt: new Date(quote.expiresAt).toISOString(),
        items: quote.items,
        indicativePricing: Boolean(quote.indicativePricing),
        proposalOnly: Boolean(quote.proposalOnly),
        /** The agent is not permitted to imply this is an order. */
        note: "This is a quote, not an order. The customer confirms it themselves and pays afterwards.",
      });
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Could not price that basket", 409);
    }
  },
});

/** The caller's own orders, and nothing that helps anyone impersonate them. */
const myOrders = define({
  name: "list_my_orders",
  description: "List the signed-in customer's recent orders with their status. Never anyone else's.",
  allowedRoles: ["USER", "ADMIN"],
  readOnly: true,
  discloses: ["OWN_RECORDS", "AREA_ONLY", "SERVER_PRICING"],
  args: { limit: "How many orders to return, 1 to 10. Defaults to 5." },
  parse: (raw) => {
    const source = asObject(raw);
    rejectUnknown(source, ["limit"]);
    return { limit: optionalInteger(source, "limit", 1, 10) ?? 5 };
  },
  run: async ({ limit }, { identity }) => {
    if (!identity) return fail("Sign in to see your orders.", 401);
    const bookings = await prisma.booking.findMany({
      // Scoped in the query, not filtered afterwards: a change to the response
      // shape cannot widen it.
      where: { userId: identity.userId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true, type: true, status: true, paymentStatus: true, fulfillment: true,
        merchantStatus: true, totalCents: true, creditAppliedCents: true, createdAt: true,
        vendor: { select: { businessName: true } },
      },
    });
    return ok({
      orders: bookings.map((booking) => ({
        bookingId: booking.id,
        type: booking.type,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        fulfillment: booking.fulfillment,
        merchantStatus: booking.merchantStatus,
        totalCents: booking.totalCents,
        creditAppliedCents: booking.creditAppliedCents,
        merchant: booking.vendor?.businessName ?? null,
        placedAt: booking.createdAt.toISOString(),
      })),
      // Handover codes, addresses and phone numbers are absent by construction,
      // not stripped afterwards.
      limits: ["Handover codes, addresses and contact details are never returned by this tool."],
    });
  },
});

/** Where one order is up to, without the parts that verify a handover. */
const orderStatus = define({
  name: "order_status",
  description: "The current state of one of the signed-in customer's own orders.",
  allowedRoles: ["USER", "ADMIN"],
  readOnly: true,
  discloses: ["OWN_RECORDS", "AREA_ONLY"],
  args: { bookingId: "The order's reference, from list_my_orders." },
  parse: (raw) => {
    const source = asObject(raw);
    rejectUnknown(source, ["bookingId"]);
    return { bookingId: requireString(source, "bookingId", 100) };
  },
  run: async ({ bookingId }, { identity }) => {
    if (!identity) return fail("Sign in to check an order.", 401);
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true, userId: true, type: true, status: true, paymentStatus: true,
        merchantStatus: true, fulfillment: true, dispatchReady: true, driverId: true,
        vendor: { select: { businessName: true } },
      },
    });
    // 404 rather than 403: confirming the order exists is itself a disclosure.
    if (!booking || booking.userId !== identity.userId) return fail("Order not found", 404);

    return ok({
      bookingId: booking.id,
      type: booking.type,
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      merchantStatus: booking.merchantStatus,
      fulfillment: booking.fulfillment,
      // Whether someone is assigned, not who they are or where they are.
      generalAssigned: Boolean(booking.driverId),
      merchant: booking.vendor?.businessName ?? null,
      limits: [
        "This tool cannot tell you where the General is. Live tracking is on the order's own page.",
        "Handover codes are never returned here, to anyone.",
      ],
    });
  },
});

/** What the customer has to spend, and what this order could take. */
const rewardsSummary = define({
  name: "my_reward_credit",
  description: "The signed-in customer's reward credit, and how much of a given order it could cover.",
  allowedRoles: ["USER", "ADMIN"],
  readOnly: true,
  discloses: ["OWN_RECORDS", "SERVER_PRICING"],
  args: { bookingId: "Optional. An order to check the applicable credit against." },
  parse: (raw) => {
    const source = asObject(raw);
    rejectUnknown(source, ["bookingId"]);
    return { bookingId: optionalString(source, "bookingId", 100) };
  },
  run: async ({ bookingId }, { identity }) => {
    if (!identity) return fail("Sign in to see your credit.", 401);
    const config = rewardsConfig();
    const balance = await rewardBalance(identity.userId);

    let applicable: number | null = null;
    if (bookingId) {
      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        select: { userId: true, total: true, totalCents: true, creditAppliedCents: true },
      });
      if (!booking || booking.userId !== identity.userId) return fail("Order not found", 404);
      const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
      applicable = booking.creditAppliedCents > 0
        ? 0
        : Math.min(creditCeilingFor(totalCents, config), balance.availableCents);
    }

    return ok({
      enabled: config.enabled,
      availableCents: balance.availableCents,
      pendingCents: balance.pendingCents,
      applicableToOrderCents: applicable,
      maxRedeemPercent: config.maxRedeemPercent,
      expiring: balance.lots
        .filter((lot) => lot.expiresAt)
        .map((lot) => ({ remainingCents: lot.remainingCents, expiresAt: lot.expiresAt?.toISOString() })),
    });
  },
});

/**
 * The first consequential tool: it commits the customer's credit to an order.
 *
 * It needs `confirmed: true`, and the underlying helper refuses once a provider
 * session exists. It leaves a CREDIT_APPLIED event on the booking, so "the
 * customer agreed to this through the concierge" is a fact on the record rather
 * than an inference from a chat log.
 */
const applyCredit = define({
  name: "apply_reward_credit",
  description:
    "Apply the customer's reward credit to one of their unpaid orders. Needs explicit confirmation and cannot run after checkout starts.",
  allowedRoles: ["USER"],
  readOnly: false,
  auditEvent: "CREDIT_APPLIED",
  discloses: ["OWN_RECORDS", "SERVER_PRICING"],
  args: {
    bookingId: "The unpaid order to apply credit to.",
    creditCents: "How much credit to apply, in cents. The server caps it.",
  },
  parse: (raw) => {
    const source = asObject(raw);
    rejectUnknown(source, ["bookingId", "creditCents"]);
    const creditCents = optionalInteger(source, "creditCents", 1, 5_000_000);
    if (creditCents === undefined) throw new Error("creditCents is required");
    return { bookingId: requireString(source, "bookingId", 100), creditCents };
  },
  run: async ({ bookingId, creditCents }, { identity }) => {
    if (!identity) return fail("Sign in first.", 401);
    const outcome = await applyCreditToBooking({ bookingId, userId: identity.userId, requestedCents: creditCents });
    return outcome.ok
      ? ok({
          creditAppliedCents: outcome.creditAppliedCents,
          amountDueCents: outcome.amountDueCents,
          note: "The customer still pays the remaining amount themselves.",
        })
      : fail(outcome.reason, outcome.status);
  },
});

/**
 * The second consequential tool: it raises a support case.
 *
 * Severity stays the platform's decision. A safety report is critical however
 * calmly it was written, and the response carries the notice that says plainly
 * NOWWW is not an emergency service.
 */
const raiseSupport = define({
  name: "open_support_case",
  description:
    "Open a support case for the signed-in customer, optionally about one of their own orders. Needs explicit confirmation.",
  allowedRoles: ["USER", "VENDOR", "DRIVER"],
  readOnly: false,
  auditEvent: "SUPPORT_OPENED",
  discloses: ["OWN_RECORDS"],
  args: {
    category: `One of: ${CATEGORIES.join(", ")}.`,
    subject: "One line describing the problem.",
    body: "What happened, in the customer's own words.",
    bookingId: "Optional. An order the customer is actually part of.",
  },
  parse: (raw) => {
    const source = asObject(raw);
    rejectUnknown(source, ["category", "subject", "body", "bookingId"]);
    const category = oneOf(source, "category", CATEGORIES);
    if (!category) throw new Error(`category must be one of: ${CATEGORIES.join(", ")}`);
    const body = requireString(source, "body", 4000);
    if (body.length < 10) throw new Error("body must describe what happened");
    return {
      category: category as SupportCategory,
      subject: requireString(source, "subject", 160),
      body,
      bookingId: optionalString(source, "bookingId", 100),
    };
  },
  run: async ({ category, subject, body, bookingId }, { identity }) => {
    if (!identity) return fail("Sign in first.", 401);
    if (bookingId && !(await mayRaiseAgainst(identity.userId, identity.role, bookingId))) {
      return fail("Order not found", 404);
    }
    const raisedAs = await actorRoleForBooking(identity.userId, identity.role, bookingId ?? null);
    const created = await openCase({
      raisedById: identity.userId, raisedAs, category, subject, body, bookingId: bookingId ?? null,
    });
    if (bookingId) {
      await recordBookingEvent({
        bookingId,
        event: "SUPPORT_OPENED",
        actorType: raisedAs,
        actorId: identity.userId,
        metadata: { reason: "support case", reference: created.reference, category, via: "agent" },
      });
    }
    return ok({
      reference: created.reference,
      severity: created.severity,
      ...(category === "SAFETY" ? { safetyNotice: SAFETY_NOTICE } : {}),
    });
  },
});

export const AGENT_TOOLS: Registry = Object.fromEntries(
  [searchCatalogue, quoteBasket, myOrders, orderStatus, rewardsSummary, applyCredit, raiseSupport].map((tool) => [
    tool.name,
    tool,
  ]),
);

/**
 * Field names that must never appear in a tool's output.
 *
 * Enumerated here so the rule is a property of the registry rather than a habit,
 * and asserted by a test that walks every tool's actual response — by key and by
 * value, since a leak under an innocent key name is still a leak.
 *
 * `prepare_basket_quote` deliberately returns a signed quote token. That is not a
 * secret being disclosed: it is the caller's own quote, HMAC-signed, bound to
 * their account and expiring in ten minutes, and it is useless to anyone else.
 */
export const FORBIDDEN_OUTPUT_KEYS = [
  "otpCode", "pickupCode", "phone", "email", "supabaseId", "password",
  "authSecret", "stripeSessionId", "stripePaymentIntentId", "ozowTransactionId",
  "ozowReference", "address",
] as const;
