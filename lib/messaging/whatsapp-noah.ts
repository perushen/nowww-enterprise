import type { MealPlan } from "@/lib/meal-plans";
import { actionHref } from "@/lib/noah-links";
import type { SafetyResponse } from "@/lib/safety";
import { formatZar } from "@/lib/utils";
import { PILOT_PROPOSAL, pilotProposalNote } from "@/lib/pilot-proposal";
import { WHATSAPP_REPLY_LIMIT } from "@/lib/messaging/whatsapp";

/**
 * Noah's answer, written for WhatsApp.
 *
 * The website shows a proposal as cards with Add buttons. WhatsApp has only
 * text, and a person reading it on a phone, so the same answer is written out:
 * Noah's words, the products he found with our prices, and one link to where
 * they can be reviewed and paid for.
 *
 * WHAT IT WILL NOT DO. It never takes an order or a payment in the chat, and
 * says so, because a customer who types "yes" to a list of products would
 * otherwise reasonably believe they had bought them. Checkout stays on NOWWW,
 * where the customer sees the full total, the fees and the store before paying.
 * It also never shows a price as firmer than it is: a shelf price nobody at the
 * store has confirmed is marked, and a store that is only listed as a preview
 * is not offered as somewhere to order from.
 */

type Product = {
  id?: string;
  name: string;
  priceCents: number;
  vendorId: string;
  merchant: string;
  proposalOnly?: boolean;
  priceConfirmed?: boolean;
  servedHot?: boolean;
};

type Suggestion = { type: string; title: string; pickupQuery?: string; destinationQuery?: string };

type Answer = {
  reply: string;
  knowledge?: string;
  knowledgeNote?: string;
  plan?: MealPlan;
  products?: Product[];
  actions?: Suggestion[];
};

/** A phone screen, not a catalogue. The rest are one tap away. */
export const WHATSAPP_PRODUCT_LIMIT = 6;

/** Said on every answer that lists something, so nobody believes a reply is a purchase. */
export const NOT_AN_ORDER = "Nothing is ordered until you review it and pay on NOWWW.";

const METHOD_SHORTENED = "…the method is shortened here to fit WhatsApp; the NOWWW app shows every step.";

export function noahForWhatsApp(answer: Answer, siteUrl: string): string {
  const site = siteUrl.replace(/\/$/, "");
  const products = dedupe(answer.products ?? []);
  const shown = products.slice(0, WHATSAPP_PRODUCT_LIMIT);
  // General knowledge first, labelled, then what NOWWW actually has for it:
  // a recipe, then its ingredients.
  const sections: string[] = [];
  if (answer.knowledge?.trim()) {
    sections.push(`${answer.knowledgeNote || "From Noah’s general knowledge — not a NOWWW listing."}\n${answer.knowledge.trim()}`);
  }
  sections.push(answer.reply.trim());

  // A meal plan: each store its own list, its own subtotal and its own link,
  // because each is its own order. What isn't listed is named.
  if (answer.plan) {
    const plan = answer.plan;
    plan.stores.forEach((store, i) => {
      const head = `${plan.stores.length > 1 ? `Store ${i + 1} of ${plan.stores.length}: ` : ""}${store.merchant}`;
      const lines = store.items.map((it) => `• ${it.quantity} × ${it.name} — ${formatZar((it.quantity * it.unitCents) / 100)}${it.halaalNamed ? " (named halaal by the store)" : ""}${it.indicative ? " (price not confirmed)" : ""}`);
      // A pilot proposal cannot take an order, so it gets no "pay" link.
      const close = store.proposalOnly
        ? `Indicative total ${formatZar(store.subtotalCents / 100)}. ${pilotProposalNote(store.merchant)}`
        : `Items ${formatZar(store.subtotalCents / 100)}, before delivery.\nReview and pay: ${site}/merchants/${encodeURIComponent(store.vendorId)}`;
      sections.push([head + (store.proposalOnly ? ` (${PILOT_PROPOSAL.toLowerCase()})` : ""), ...lines, close].join("\n"));
    });
    const missing = plan.missing.filter((m) => !m.optional);
    if (missing.length) sections.push(`Not on NOWWW near you yet: ${missing.map((m) => `${m.item.toLowerCase()} (${m.need})`).join(", ")}.`);
    // A pilot proposal's note is already its store's closing line here, and
    // a phone screen does not need it twice.
    const said = sections.join("\n");
    const notes = plan.notes.filter((note) => !said.includes(note));
    if (notes.length) sections.push(notes.join("\n"));
    if (plan.stores.length) sections.push(NOT_AN_ORDER);
  }

  if (shown.length) {
    const lines = shown.map((p) => {
      const notes = [
        p.priceConfirmed === false ? "price not yet confirmed by the store" : "",
        p.servedHot ? "served hot" : "",
      ].filter(Boolean);
      return `• ${p.name} — ${formatZar(p.priceCents / 100)}, ${p.merchant}${notes.length ? ` (${notes.join("; ")})` : ""}`;
    });
    if (products.length > shown.length) lines.push(`…and ${products.length - shown.length} more on NOWWW.`);
    sections.push(lines.join("\n"));

    const stores = [...new Map(shown.map((p) => [p.vendorId, p])).values()];
    const proposals = stores.filter((p) => p.proposalOnly).map((p) => p.merchant);
    const orderable = stores.filter((p) => !p.proposalOnly);
    if (proposals.length) {
      sections.push(`${list(proposals)} ${proposals.length === 1 ? "is a pilot proposal" : "are pilot proposals"} and can't take orders yet.`);
    }
    if (orderable.length === 1) {
      sections.push(`Review and pay: ${site}/merchants/${encodeURIComponent(orderable[0].vendorId)}\n${NOT_AN_ORDER}`);
    } else if (orderable.length > 1) {
      // One basket holds one store, so there is no single link that is honest
      // about several. Noah on the web can build the basket store by store.
      sections.push(`Choose and pay with Noah: ${site}/agent\n${NOT_AN_ORDER}`);
    }
  }

  for (const action of (answer.actions ?? []).slice(0, 2)) {
    sections.push(`${action.title}: ${site}${actionHref(action)}`);
  }

  if (shown.some((product) => !product.proposalOnly) || answer.plan?.stores.some((store) => !store.proposalOnly)) {
    sections.push("Choose the items on the website; this chat does not preload a basket.");
  }

  const text = sections.filter(Boolean).join("\n\n");
  // Meta cuts a reply at its limit, which would take the store lists and pay
  // links off the end. The method is what gives way, at a step boundary.
  if (text.length <= WHATSAPP_REPLY_LIMIT || !answer.knowledge?.trim()) return text;
  const over = text.length - WHATSAPP_REPLY_LIMIT + METHOD_SHORTENED.length + 2;
  const knowledge = sections[0];
  const kept = knowledge.slice(0, Math.max(0, knowledge.length - over));
  sections[0] = kept.slice(0, Math.max(0, kept.lastIndexOf("\n"))) + "\n" + METHOD_SHORTENED;
  // The sender can split a remaining long product list. Do not cut off its
  // final store link/disclaimer when shortening the method was insufficient.
  return sections.filter(Boolean).join("\n\n");
}

/**
 * What Noah says to "hi".
 *
 * Unlike the website there is no screen around the chat to explain what this
 * is, so Noah says it plainly, including the two things he cannot do here:
 * take payment, and search the web.
 */
export function whatsappIntroduction(siteUrl: string, options: { controlRoom?: boolean } = {}) {
  const site = siteUrl.replace(/\/$/, "");
  return [
    "Hi, I'm Noah from NOWWW.",
    "Tell me what you need — groceries, a meal, a ride or a delivery — and I'll find what's listed and send you a link to review and pay on NOWWW. I can't take payment in WhatsApp, and I can't search the web.",
    `If you're ever in danger, say so and I'll give you the emergency numbers straight away.${options.controlRoom ? " To ask a private responder near you — security, ambulance, towing and more — reply SOS." : ""} The full app: ${site}`,
  ].join("\n\n");
}

/**
 * The safety answer, for a chat with no buttons in it.
 *
 * The same reply and the same numbers as everywhere else, from lib/safety.ts.
 * Only the wording around them changes: the website's notice says "these
 * buttons call the real services", and a WhatsApp message has no buttons, so
 * a frightened person would be told to press something that is not there.
 * Sharing a location is something WhatsApp itself does, so that is said
 * instead of offering a control this message cannot carry.
 */
export const WHATSAPP_SAFETY_NOTICE =
  "NOWWW cannot send police, an ambulance or security to you. Call these numbers yourself.";

export function safetyForWhatsApp(answer: SafetyResponse): string {
  const calls = answer.actions.flatMap((a) => (a.kind === "call" ? [`${a.label}: ${a.number} (${a.detail})`] : []));
  const share = answer.actions.some((a) => a.kind === "share-location")
    ? "To show someone you trust where you are, send them your live location in WhatsApp: tap the attachment icon, then Location."
    : "";
  return [answer.reply, calls.join("\n"), share, WHATSAPP_SAFETY_NOTICE].filter(Boolean).join("\n\n");
}

function dedupe(products: Product[]) {
  return [...new Map(products.map((p) => [p.id ?? `${p.vendorId}\u0000${p.name}`, p])).values()];
}

function list(names: string[]) {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
