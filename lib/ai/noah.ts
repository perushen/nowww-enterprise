import type { CommerceProduct } from "@/lib/agent-commerce";
import { getVertexClient, vertexConfigured, VERTEX_MODEL } from "@/lib/ai/vertex";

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

export type NoahPick = { productId: string; quantity: number };

export type NoahProposal = {
  reply: string;
  picks: NoahPick[];
  needsClarification: boolean;
};

const SYSTEM = `You are Noah, a concierge for NOWWW, a South African delivery service.

You are choosing from a fixed catalogue. Obey these rules exactly:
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
- Write two or three plain sentences in South African English. No emoji, no competitor names, no markdown.

Reply ONLY with JSON of this shape:
{"reply": string, "picks": [{"productId": string, "quantity": number}], "needsClarification": boolean}`;

/**
 * What the model is allowed to see.
 *
 * The merchant's own catalogue and nothing else: no account, no order history,
 * no stored address, no phone number, no email. The customer's words are passed
 * separately and verbatim.
 */
export function catalogueForModel(catalogue: CommerceProduct[]) {
  return catalogue.slice(0, 120).map((p) => ({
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

  const value = parsed as { reply?: unknown; picks?: unknown; needsClarification?: unknown };
  const reply = typeof value.reply === "string" ? value.reply.trim().slice(0, 1200) : "";
  if (!reply) return null;

  // Bounded before anything is looked up: a model that returns ten thousand
  // picks should cost us one rejection, not ten thousand lookups.
  const picks = Array.isArray(value.picks) ? value.picks.slice(0, 20) : [];

  return {
    reply,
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
        "\n\nCUSTOMER:\n" +
        conversation.join("\n"),
      config: {
        systemInstruction: SYSTEM,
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
