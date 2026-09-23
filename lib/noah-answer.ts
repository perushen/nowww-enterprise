import { commerceCatalogue } from "@/lib/agent-commerce";
import { placeQuery, proposeFromCatalogue } from "@/lib/ai/noah";
import { parseRideIntent } from "@/lib/ride/intent";

/**
 * Noah's answer to one request, from the catalogue.
 *
 * Moved here out of the web route so that every channel Noah speaks on gives
 * the same answer. The website and WhatsApp must not drift apart: the rules
 * about what Noah may offer -- real products only, our prices, no guesses about
 * allergens, never an order created by a sentence -- are the product, and a
 * second copy of them is a second place for one to be forgotten.
 *
 * It does not check for danger. Every caller does that first, on the raw
 * message, before this runs, because somebody in trouble must not wait on a
 * catalogue or a model.
 */

export async function answerFromCatalogue(input: {
  message: string;
  /** The customer's own earlier messages, oldest first. */
  history: string[];
  /** The town the customer is shopping in. An area, never coordinates. */
  area?: string;
  /**
   * Where the answer will be read. Only the sentence introducing a list of
   * products differs: the website has a basket beside it, WhatsApp has a link.
   */
  channel?: "web" | "whatsapp";
}) {
  const { message, history, area, channel = "web" } = input;
  const context = [...history, message].join(" ");
  const budgetMatches = [...context.matchAll(/(?:budget(?:\s+is)?\s*(?:R|ZAR)?|under\s*(?:R|ZAR)?|R)\s*(\d+(?:\.\d{1,2})?)/gi)];
  const budgetCents = budgetMatches.length ? Math.round(Number(budgetMatches.at(-1)![1]) * 100) : undefined;
  const actions = [];
  // Without the model, the sentence is still split into places where it cleanly
  // can be, and anything still carrying a time is dropped rather than put in an
  // address box.
  const rideGuess = parseRideIntent(message);
  if (/ride|taxi|airport|lift/i.test(message)) actions.push({ type: "RIDE", title: "Plan your ride", notes: "Set pickup and destination to explore your route.", pickupQuery: placeQuery(rideGuess?.pickup), destinationQuery: placeQuery(rideGuess?.destination), createBooking: false });
  if (/parcel|courier|deliver a package/i.test(message)) actions.push({ type: "DELIVERY", title: "Plan a parcel delivery", notes: "Parcel pricing and dispatch need to be arranged separately.", createBooking: false });
  try {
    const catalogue = await commerceCatalogue();

    // Reasoning first, when it is switched on. The model proposes product ids
    // and the server keeps only the ones that are real, priced from our own
    // rows. Anything less than a usable answer falls through to keyword search
    // below rather than showing the customer an apology.
    const reasoned = await proposeFromCatalogue(message, history, catalogue, area);
    if (reasoned && (reasoned.products.length || reasoned.services.length || reasoned.needsClarification)) {
      // The model reasons about which services the errand needs; the server
      // decides what a suggestion is allowed to be. createBooking is set here,
      // never read from the model, because nothing Noah says may create a trip
      // or an order — the customer confirms those through the real quote flow.
      const reasonedActions = reasoned.services.map((service) => ({
        type: service.type,
        title: service.title,
        notes: service.notes,
        // Search text for the address fields, so the customer lands on a form
        // that already names the place rather than one holding their sentence.
        pickupQuery: service.pickupQuery,
        destinationQuery: service.destinationQuery,
        createBooking: false,
      }));
      return {
        reply: reasoned.reply,
        products: reasoned.products,
        picks: reasoned.picks,
        actions: reasonedActions.length ? reasonedActions : actions,
        agent: "Noah",
        bookingId: null,
        bookingIds: [],
        bookings: [],
        model: "vertex-" + (process.env.VERTEX_MODEL ?? "gemini-2.5-flash"),
        needsClarification: reasoned.needsClarification || !reasoned.products.length,
        catalogueAvailable: true,
      };
    }

    const words = context.toLowerCase().match(/[a-z]{3,}/g) || [];
    const food = /dinner|meal|food|groc|eat|vegetable|braai/i.test(context);
    const scored = catalogue.map(p => ({ product: p, score: words.filter(w => (p.name + " " + p.category).toLowerCase().includes(w)).length }));
    let matches = scored.filter(p => p.score > 0).sort((a,b) => b.score - a.score).map(p => p.product);
    let alternative = false;
    if (!matches.length && food) { matches = catalogue.filter(p => /groc|food/i.test(p.category)); alternative = true; }
    const constrained = /allerg|gluten.free|vegan|vegetarian|halal|kosher|nut.free/i.test(context);
    const products = constrained ? [] : matches.filter(p => !budgetCents || p.priceCents <= budgetCents).slice(0,6);
    let reply = products.length
      ? (alternative ? "I don’t have an exact match, but these grocery options are listed." : "I found these catalogue options.") + (channel === "whatsapp"
        ? " Open the link to choose quantities, pick delivery or collection, and see the total before you pay."
        : " Add items to your basket, adjust quantities, then review the total. This checkout is for delivery or collection; check collection arrangements with the merchant.")
      : constrained ? "The catalogue doesn’t include verified dietary or allergen information. Please confirm your requirements with the merchant before choosing a product."
      : matches.length && budgetCents ? "No matching product fits that budget. Try a different item or adjust your budget."
      : actions.length ? "I can help you plan that service through the option below. Product checkout here is for catalogue purchases."
      : "I couldn’t find a matching product. Try a product name, groceries, beauty or fashion. I can only offer products currently listed.";
    if (!catalogue.length) reply = "There are no eligible products listed for checkout yet. Please try again after merchants add their products.";
    return { reply, products, actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], model: "catalogue-search", needsClarification: !products.length, catalogueAvailable: true };
  } catch {
    return { reply: "The catalogue is unavailable right now. Please try again shortly; I haven’t created an order.", products: [], actions, bookingIds: [], model: "catalogue-search", catalogueAvailable: false };
  }
}

export type NoahAnswer = Awaited<ReturnType<typeof answerFromCatalogue>>;
