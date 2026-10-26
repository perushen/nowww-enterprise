import type { MealPlan } from "@/lib/meal-plans";
import type { WelcomeLanguage } from "@/lib/messaging/whatsapp-welcome-language";
import { actionHref } from "@/lib/noah-links";
import type { SafetyResponse } from "@/lib/safety";
import { formatZar } from "@/lib/utils";
import { PILOT_PROPOSAL, pilotProposalNote } from "@/lib/pilot-proposal";

/**
 * Noah's answer, written for WhatsApp.
 *
 * The website shows a proposal as cards with Add buttons. WhatsApp has only
 * text, and a person reading it on a phone, so the same answer is written out:
 * Noah's words, the products he found with our prices, and one link to where
 * they can be reviewed and paid for.
 *
 * Suggestions never authorise an order. Linked customers can select quantities,
 * review a signed total and explicitly confirm in chat. Card details are entered
 * only on the provider's secure page; previews and unconfirmed prices cannot sell.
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

export type WhatsAppNoahAnswer = {
  reply: string;
  knowledge?: string;
  knowledgeNote?: string;
  plan?: MealPlan;
  products?: Product[];
  actions?: Suggestion[];
};

/** Said on every answer that lists something, so nobody believes a reply is a purchase. */
export const NOT_AN_ORDER = "A suggestion is not an order. Review the full total and confirm before paying securely.";

export function noahForWhatsApp(answer: WhatsAppNoahAnswer, siteUrl: string, reviewUrl?: string): string {
  const site = siteUrl.replace(/\/$/, "");
  const products = dedupe(answer.products ?? []);
  const shown = products;
  // General knowledge first, labelled, then what NOWWW actually has for it:
  // a recipe, then its ingredients.
  const sections: string[] = [];
  if (answer.knowledge?.trim() && !reviewUrl) {
    sections.push(`${answer.knowledgeNote || "From Noah’s general knowledge — not a NOWWW listing."}\n${answer.knowledge.trim()}`);
  }
  sections.push(answer.reply.trim());
  if (reviewUrl) sections.push(`Review your selection: ${reviewUrl}\n${NOT_AN_ORDER}`);

  // A meal plan: each store its own list, its own subtotal and its own link,
  // because each is its own order. What isn't listed is named.
  if (answer.plan) {
    const plan = answer.plan;
    plan.stores.forEach((store, i) => {
      const head = `${plan.stores.length > 1 ? `Store ${i + 1} of ${plan.stores.length}: ` : ""}${store.merchant}`;
      const lines = store.items.map((it) => `• ${it.quantity} × ${it.name} — ${formatZar((it.quantity * it.unitCents) / 100)}${it.halaalNamed ? " (named halaal by the store)" : ""}${it.indicative ? " (price not confirmed)" : ""}`);
      // A pilot proposal cannot take an order, so it gets no "pay" link.
      const hasIndicativePrice = store.items.some((item) => item.indicative);
      const close = store.proposalOnly
        ? `Indicative total ${formatZar(store.subtotalCents / 100)}. ${pilotProposalNote(store.merchant)}`
        : hasIndicativePrice
          ? `Listed items ${formatZar(store.subtotalCents / 100)}, before delivery. Some prices are unconfirmed; confirm the current total before checkout.${reviewUrl ? "" : `\nReview listings: ${site}/merchants/${encodeURIComponent(store.vendorId)}`}`
          : `Items ${formatZar(store.subtotalCents / 100)}, before delivery.${reviewUrl ? "" : `\nReview and pay: ${site}/merchants/${encodeURIComponent(store.vendorId)}`}`;
      sections.push([head + (store.proposalOnly ? ` (${PILOT_PROPOSAL.toLowerCase()})` : ""), ...lines, close].join("\n"));
    });
    const missing = plan.missing.filter((m) => !m.optional);
    if (missing.length) sections.push(`Not on NOWWW near you yet: ${missing.map((m) => `${m.item.toLowerCase()} (${m.need})`).join(", ")}.`);
    const optional = plan.missing.filter((m) => m.optional);
    if (optional.length) sections.push(`Optional items not listed: ${optional.map((m) => `${m.item.toLowerCase()} (${m.need})`).join(", ")}.`);
    // A pilot proposal's note is already its store's closing line here, and
    // a phone screen does not need it twice.
    const said = sections.join("\n");
    const notes = plan.notes.filter((note) => !said.includes(note));
    if (notes.length) sections.push(notes.join("\n"));
    if (plan.stores.length && !reviewUrl) sections.push(NOT_AN_ORDER);
  }

  if (shown.length) {
    const lines = shown.map((p) => {
      const notes = [
        p.priceConfirmed === false ? "price not yet confirmed by the store" : "",
        p.servedHot ? "served hot" : "",
      ].filter(Boolean);
      return `• ${p.name} — ${formatZar(p.priceCents / 100)}, ${p.merchant}${notes.length ? ` (${notes.join("; ")})` : ""}`;
    });
    sections.push(lines.join("\n"));

    const stores = [...new Map(shown.map((p) => [p.vendorId, p])).values()];
    const proposals = stores.filter((p) => p.proposalOnly).map((p) => p.merchant);
    const orderable = stores.filter((p) => !p.proposalOnly);
    if (proposals.length) {
      sections.push(`${list(proposals)} ${proposals.length === 1 ? "is a pilot store" : "are pilot stores"} and can't take orders yet.`);
    }
    if (orderable.length === 1 && !reviewUrl) {
      const merchant = orderable[0];
      const uncertain = shown.some((p) => p.vendorId === merchant.vendorId && p.priceConfirmed === false);
      sections.push(`${uncertain ? "Review listings and confirm prices" : "Review and pay"}: ${site}/merchants/${encodeURIComponent(merchant.vendorId)}\n${NOT_AN_ORDER}`);
    } else if (orderable.length > 1 && !reviewUrl) {
      // Different merchants have separate baskets and checkout. If a listing
      // price is unverified, never present it as a ready-to-pay offer.
      const uncertain = shown.some((p) => !p.proposalOnly && p.priceConfirmed === false);
      sections.push(`${uncertain ? "Review listings with Noah and confirm prices" : "Choose and pay with Noah"}: ${site}/agent\n${NOT_AN_ORDER}`);
    }
  }

  for (const action of answer.actions ?? []) {
    sections.push(`${action.title}: ${site}${actionHref(action)}`);
  }

  if (shown.some((product) => !product.proposalOnly) || answer.plan?.stores.some((store) => !store.proposalOnly)) {
    sections.push(reviewUrl ? "Your selection is saved for 30 minutes. Meal and shopping-list quantities carry into review; search results stay choices until you add them. Adjust quantities and review each merchant before checkout." : "Choose the items on the website; this chat does not preload a basket.");
  }

  // The web renders every recipe even when the request didn't explicitly say
  // "method". Keep those same steps here; the turn handler pages long answers.
  if (answer.plan?.recipes.length && !answer.knowledge?.trim()) {
    sections.push("General cooking knowledge from Noah — check ingredients and dietary requirements with the merchant.");
    for (const recipe of answer.plan.recipes) sections.push([
      `${recipe.title} · Serves ${recipe.serves} · Prep ${recipe.prepMinutes} min · Cook ${recipe.cookMinutes} min`,
      ...recipe.steps.map((step, index) => `${index + 1}. ${step}`),
    ].join("\n"));
  }
  if (reviewUrl && answer.knowledge?.trim()) sections.push(`${answer.knowledgeNote || "From Noah’s general knowledge — not a NOWWW listing."}\n${answer.knowledge.trim()}`);
  return sections.filter(Boolean).join("\n\n");
}

/**
 * What Noah says to "hi".
 *
 * Unlike the website there is no screen around the chat to explain what this
 * is, so Noah says it plainly, including the two things he cannot do here:
 * take payment, and search the web.
 */
export function whatsappIntroduction(siteUrl: string, options: { controlRoom?: boolean; language?: WelcomeLanguage } = {}) {
  const site = siteUrl.replace(/\/$/, "");
  if (options.language === "zu") return [
    "Sawubona, nginguNoah wakwaNOWWW.",
    "Ngitshele okudingayo: ukudla, uhambo noma ukulethwa. Ngitshele isabelomali sakho, izidingo zokudla nedolobha.",
    "Phendula BASKET ukuze ukhethe izinto, noma CHECKOUT ukuze uhlole isamba. Akukho oda noma inkokhelo ngaphandle kwemvume yakho. Faka ikhadi ekhasini lokukhokha elivikelekile kuphela. Angikwazi ukusesha ku-inthanethi.",
    `Uma usengozini, ngingakunika izinombolo eziphuthumayo.${options.controlRoom ? " SOS ivula izindlela zosizo; ayithumeli abezimo eziphuthumayo." : ""} ${site}`, 
  ].join("\n\n");
  if (options.language === "af") return [
    "Hallo, ek is Noah van NOWWW.",
    "Vertel my wat jy nodig het: inkopies, 'n rit of aflewering. Noem gerus jou begroting, dieet en dorp.",
    "Antwoord BASKET om items te kies, of CHECKOUT om die totaal na te gaan. Geen bestelling of betaling sonder jou uitdruklike toestemming nie. Gebruik slegs die veilige betaalblad vir kaartbesonderhede. Ek kan nie die internet deursoek nie.",
    `In gevaar? Ek kan noodnommers deel.${options.controlRoom ? " SOS wys hulpopsies, nie nooddiensversending nie." : ""} ${site}`, 
  ].join("\n\n");
  return [
    "Hi, I'm Noah from NOWWW.",
    "What can I help with — groceries, meal planning, a ride or delivery? Tell me your budget, dietary needs or town.",
    "Reply BASKET to select items, or CHECKOUT to review the total. Nothing is ordered or charged without your confirmation. I'll send a secure payment link; enter card details only on the provider's page. I can't search the web here.",
    `In danger? Ask for emergency numbers.${options.controlRoom ? " SOS opens support options, not emergency dispatch." : ""} ${site}`, 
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
