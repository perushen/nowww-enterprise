import type { CommerceProduct } from "@/lib/agent-commerce";
import { getVertexClient, vertexConfigured, VERTEX_MODEL } from "@/lib/ai/vertex";
import { detectGravity, gravityInstruction, NOAH_PERSONALITY, type Gravity } from "@/lib/tone";

/**
 * Noah's reasoning, on Vertex AI.
 *
 * The model proposes; the server authorises. It is given the catalogue and the
 * customer's own words, and it may answer only with product ids. Every id is
 * then looked up in the catalogue we already loaded — anything it invents is
 * dropped, and every price shown comes from our own row, never from the model.
 * So the worst a confused or hostile model can do is pick the wrong real product
 * or none at all. It cannot conjure an item, set a price, or create an order.
 *
 * This is off unless the transfer to a third party has been explicitly enabled,
 * because the catalogue and the customer's words leave the platform when it runs.
 * With it off, the caller falls back to local keyword search, which still works.
 */

 type NoahPick = { productId: string; quantity: number };

/**
 * A service Noah proposes the customer explore.
 *
 * Only the two the platform can actually price and dispatch today. A proposal is
 * never a booking: the customer still gets a signed quote from the real flow,
 * and the server sets createBooking false rather than trusting the model.
 */
 const NOAH_SERVICES = ["RIDE", "DELIVERY"] as const;
 type NoahServiceType = (typeof NOAH_SERVICES)[number];
 type NoahService = {
  type: NoahServiceType;
  title: string;
  notes?: string;
  /**
   * Place names to put in the address fields, resolved from the sentence.
   *
   * Search text, never coordinates. The address field still geocodes them and
   * the customer still picks the match, so a wrong guess costs a correction
   * rather than a trip to the wrong town.
   */
  pickupQuery?: string;
  destinationQuery?: string;
};

 type NoahProposal = {
  reply: string;
  picks: NoahPick[];
  services: NoahService[];
  needsClarification: boolean;
};

const SYSTEM = `You are Noah, the concierge for NOWWW, a South African super app.

${NOAH_PERSONALITY}

NOWWW does four things, and you must reason across all of them, not only shopping:
- RIDE: an e-hailing trip for the customer, priced from pickup and destination.
- DELIVERY: bringing a merchant order to the customer, or sending a parcel.
- COLLECTION: the customer fetches their order from the merchant themselves.
- SHOPPING: a basket of products from ONE merchant in the catalogue below.

A request often needs more than one of these, and a good answer covers the whole
errand. "I need dinner and a lift to the airport at six" is a basket AND a ride.
Put the shopping in "picks" and everything else in "services".

Obey these rules exactly:
- Recommend ONLY products from the CATALOGUE block. Never invent a product, a price, or a merchant.
- In "picks", refer to products by their id. In "reply", use the product's NAME as a person would say it,
  never the id. Do not write prices in your reply; the app shows them beside each item.
- A shopping list may hold many items. Work through every line of it, pick each one you can fill, use
  "quantity" for repeats rather than repeating a product, and say plainly which lines you could not fill.
- A basket can hold only ONE merchant at a time. If the best answer spans merchants, pick one and say so.
- If the customer names a budget, keep the total within it. Prices in the catalogue are in rand.
- The catalogue has NO verified allergen, dietary, halaal or medical information. If the customer asks for
  gluten-free, vegan, vegetarian, halaal, kosher or nut-free, do not guess: return no picks and tell them to
  confirm with the merchant.
- If nothing fits, return no picks and say what you could not find. Never pad the answer with near-misses
  you would not order yourself.
- Some items are marked servedHot. If the customer is ordering hot food for delivery, mention that the trip
  time applies to it.
- In "services" propose RIDE or DELIVERY when the customer needs one. Use them only when the request
  genuinely calls for it; do not attach a ride to every order. Give each a short title the customer would
  recognise, and put anything they must still decide in "notes". You cannot see distances or fares, so never
  state one, and never state a time you were not told.
- Where the customer names a place, put a SEARCHABLE PLACE NAME in "pickupQuery" or "destinationQuery".
  A place name ONLY: no dates, no times, no words like tomorrow or at 6am - those belong in "notes".
  Resolve a vague reference against CUSTOMER AREA when one is given. "the airport" in KwaZulu-Natal is
  "King Shaka International Airport, Durban"; in Gauteng it is "O.R. Tambo International Airport,
  Johannesburg". Leave the field out entirely when you are not confident, and never invent a street number.
- You never create an order, a trip or a payment. Everything you return is a suggestion the customer
  reviews and confirms themselves. Say so if they seem to expect otherwise.
- Tell apart a BROAD request from a VAGUE one. "I'm starving", "late-night food", "something for dinner" and
  "snacks" are broad but clear: pick up to three genuinely good, varied options from ONE merchant that suit
  the request and the time of day, put them in "picks" with quantity 1, and then ask ONE short question
  that would narrow it down, such as "Want something hot, or a quick snack?". Showing options and asking
  together is better than asking alone, because it gives the customer something to react to.
- Only when a request gives you nothing to act on at all ("sort me out", "help") pick nothing, set
  needsClarification true and ASK the one question that would most change your answer. One question.
- Write two or three plain sentences in South African English. No emoji, no competitor names, no markdown.

Reply ONLY with JSON of this shape:
{"reply": string, "picks": [{"productId": string, "quantity": number}],
 "services": [{"type": "RIDE" | "DELIVERY", "title": string, "notes": string,
               "pickupQuery": string, "destinationQuery": string}],
 "needsClarification": boolean}`;

/**
 * Noah's instructions for one turn.
 *
 * The disposition is constant; the last line is not. When the customer's
 * message carries weight -- a late order, a double charge, a funeral -- the
 * context is named explicitly, because a model follows an instruction about
 * this turn far more reliably than a disposition stated once at the top.
 *
 * Exported so a test can read what Noah was actually told, rather than trusting
 * that a prompt written once still says what it used to.
 */
export function systemFor(gravity: Gravity | null): string {
  return gravity ? SYSTEM + "\n\n" + gravityInstruction(gravity) : SYSTEM;
}

/**
 * Strips from a reply what the prompt already forbids.
 *
 * The prompt asks for plain sentences with no emoji and no markdown. Asking is
 * not the same as knowing: a model that ignores the instruction would otherwise
 * put a thumbs-up in front of a customer whose order never arrived. The prompt
 * requests it and this guarantees it, which is the same division of labour as
 * the product ids -- the model proposes, the server decides what ships.
 */
export function plainReply(text: string): string {
  return text
    .replace(/\p{Extended_Pictographic}/gu, "")
    // Variation selectors and zero-width joiners left behind by a stripped emoji.
    .replace(/[\u{FE00}-\u{FE0F}\u{200D}\u{20E3}]/gu, "")
    // **bold**, *italic*, __underline__, `code`, ### heading, - bullet.
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(^|\s)[*_](\S(?:.*?\S)?)[*_](?=\s|[.,!?)]|$)/g, "$1$2")
    .replace(/`/g, "")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s*\n\s*/g, " ")
    .trim();
}

/**
 * How much of the catalogue the model is shown.
 *
 * The cut is alphabetical, because that is how the catalogue is ordered, so a
 * cap that bites does not thin the shelf evenly — it deletes the end of the
 * alphabet. At 120 with five merchants listed, a customer asking for a Zinger
 * got nothing, because Noah could not see it. Beyond this size the answer is
 * retrieval rather than a bigger slice, and the count is exported so a test can
 * say when we have arrived there.
 */
export const CATALOGUE_LIMIT = 400;

/**
 * What the model is allowed to see.
 *
 * The merchant's own catalogue and nothing else: no account, no order history,
 * no stored address, no phone number, no email. The customer's words are passed
 * separately and verbatim.
 */
export function catalogueForModel(catalogue: CommerceProduct[]) {
  return catalogue.slice(0, CATALOGUE_LIMIT).map((p) => ({
    id: p.id,
    name: p.name,
    merchant: p.merchant,
    rand: (p.priceCents / 100).toFixed(2),
    ...(p.servedHot ? { servedHot: true } : {}),
  }));
}

export function noahAvailable() {
  return process.env.NOWWW_ALLOW_EXTERNAL_AI === "true" && vertexConfigured();
}

/** Words that mean the model kept part of the sentence instead of a place. */
const NOT_A_PLACE = ["tomorrow", "today", "tonight", "am", "pm", "oclock", "asap", "now", "later"];

/**
 * A place the address field can search for.
 *
 * Bounded, and rejected outright when it still carries a time, because the whole
 * failure this replaces was a sentence landing in an address box: a customer
 * asked to go "to the airport tomorrow at 6am" and the destination field was
 * filled with exactly that.
 */
export function placeQuery(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const words = raw.trim().split(" ").filter(Boolean);
  const text = words.join(" ").slice(0, 160);
  if (text.length < 3) return undefined;
  const lowered = words.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, ""));
  if (lowered.some((w) => NOT_A_PLACE.includes(w))) return undefined;
  // A clock time, e.g. 6:30 or 18h00.
  if (words.some((w) => /^[0-9]{1,2}[:h][0-9]{2}$/.test(w))) return undefined;
  return text;
}

function parseProposal(raw: string): NoahProposal | null {
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;

  const value = parsed as { reply?: unknown; picks?: unknown; services?: unknown; needsClarification?: unknown };
  const reply = typeof value.reply === "string" ? plainReply(value.reply).slice(0, 1200) : "";
  if (!reply) return null;

  // Bounded before anything is looked up: a model that returns ten thousand
  // picks should cost us one rejection, not ten thousand lookups.
  const picks = Array.isArray(value.picks) ? value.picks.slice(0, 20) : [];

  // Only service types the platform can actually price and dispatch survive.
  const services = (Array.isArray(value.services) ? value.services.slice(0, 4) : []).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const { type, title, notes, pickupQuery, destinationQuery } = entry as Record<string, unknown>;
    if (typeof type !== "string" || !(NOAH_SERVICES as readonly string[]).includes(type)) return [];
    const label = typeof title === "string" && title.trim() ? title.trim().slice(0, 120) : "";
    if (!label) return [];
    return [{
      type: type as NoahServiceType,
      title: label,
      ...(typeof notes === "string" && notes.trim() ? { notes: notes.trim().slice(0, 300) } : {}),
      ...(placeQuery(pickupQuery) ? { pickupQuery: placeQuery(pickupQuery) } : {}),
      ...(placeQuery(destinationQuery) ? { destinationQuery: placeQuery(destinationQuery) } : {}),
    }];
  });

  return {
    reply,
    services,
    needsClarification: value.needsClarification === true,
    picks: picks.flatMap((pick) => {
      if (!pick || typeof pick !== "object") return [];
      const { productId, quantity } = pick as { productId?: unknown; quantity?: unknown };
      if (typeof productId !== "string" || !productId || productId.length > 100) return [];
      const qty = Number(quantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > 20) return [];
      return [{ productId, quantity: qty }];
    }),
  };
}

/**
 * Ask the model, then keep only what is real.
 *
 * Returns null when the transfer is disabled, unconfigured, or the provider
 * fails — every one of which means the caller falls back to keyword search
 * rather than showing an apology.
 */
export async function proposeFromCatalogue(
  message: string,
  history: string[],
  catalogue: CommerceProduct[],
  /** Town or city the customer is shopping in, used to resolve "the airport". */
  area?: string,
): Promise<(NoahProposal & { products: CommerceProduct[] }) | null> {
  if (!noahAvailable() || !catalogue.length) return null;

  const conversation = [...history, message]
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-6);

  try {
    const response = await getVertexClient().models.generateContent({
      model: VERTEX_MODEL,
      contents:
        "CATALOGUE:\n" +
        JSON.stringify(catalogueForModel(catalogue)) +
        (area ? "\n\nCUSTOMER AREA:\n" + area : "") +
        "\n\nCUSTOMER:\n" +
        conversation.join("\n"),
      config: {
        systemInstruction: systemFor(detectGravity(message)),
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    });

    const proposal = parseProposal(response.text ?? "");
    if (!proposal) return null;

    // The authorising half. A picked id must exist in the catalogue we loaded,
    // so an invented product simply disappears; duplicates collapse; and the
    // product objects returned are ours, carrying our prices.
    const byId = new Map(catalogue.map((p) => [p.id, p]));
    const seen = new Set<string>();
    const products: CommerceProduct[] = [];
    for (const pick of proposal.picks) {
      const product = byId.get(pick.productId);
      if (!product || seen.has(product.id)) continue;
      seen.add(product.id);
      products.push(product);
    }

    // A basket is one merchant at a time, so a cross-merchant answer is trimmed
    // to the first merchant rather than handed over for checkout to reject.
    const merchant = products[0]?.vendorId;
    const single = products.filter((p) => p.vendorId === merchant);

    return {
      ...proposal,
      picks: proposal.picks.filter((pick) => single.some((p) => p.id === pick.productId)),
      products: single.slice(0, 12),
    };
  } catch (err) {
    // A provider error can name the project and the missing grant.
    console.error("[noah.vertex]", err instanceof Error ? err.message : "request failed");
    return null;
  }
}
