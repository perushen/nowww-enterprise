import { commerceCatalogue } from "@/lib/agent-commerce";
import { jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { noahAvailable, placeQuery, proposeFromCatalogue } from "@/lib/ai/noah";
import { detectSafety, safetyResponse } from "@/lib/safety";
import { detectGravity, gravityAcknowledgement, GRAVITY_HAS_ROUTE } from "@/lib/tone";
import { catalogueWords, scoreProduct } from "@/lib/agent/catalogue-words";
import { parseRideIntent } from "@/lib/ride/intent";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  // Anonymous and it reads the catalogue on every call. When reasoning is
  // enabled each call is also billed by the provider, so it is counted against
  // the tighter allowance in that case.
  const limited = enforce(req, noahAvailable() ? "externalAi" : "publicRead");
  if (limited) return limited;
  let body;
  try { body = await req.json(); } catch { return jsonError("Invalid JSON", 400); }
  if (!body || typeof body.message !== "string" || !body.message.trim() || body.message.length > 2000) return jsonError("Enter a request of up to 2,000 characters.", 400);
  const message = body.message.trim();

  // Before the catalogue, before any model. Someone in danger must not wait on a
  // language model, must not have their words sent to a third party, and must
  // never be offered dinner. Checked on the latest message only: a past request
  // for help must not keep hijacking an ordinary follow-up.
  const danger = detectSafety(message);
  if (danger) {
    const safety = safetyResponse(danger);
    return jsonOk({
      mode: "safety",
      reply: safety.reply,
      safety,
      products: [],
      actions: [],
      agent: "Noah",
      bookingId: null,
      bookingIds: [],
      bookings: [],
      model: "safety",
      needsClarification: false,
      catalogueAvailable: true,
    });
  }

  /**
   * Below an emergency, and handled differently.
   *
   * A double charge, an order that never came or a complaint is not a shopping
   * request, and keyword-searching the catalogue for it produces "I couldn't
   * find a matching product. Try a product name, groceries, beauty or fashion."
   * That is what a person reporting a double charge was being told, on the
   * surface the pilot actually runs, because reasoning is off by default.
   *
   * Answered here, before the catalogue is read and before any model is asked,
   * so the complaint is not also sent to a third party to no purpose. Grief,
   * illness and distress are NOT caught here: somebody who mentioned a funeral
   * and then asked for catering still wants the catering, so they fall through
   * to the normal path and are acknowledged there.
   */
  const weight = detectGravity(message);
  if (weight && GRAVITY_HAS_ROUTE.has(weight)) {
    return jsonOk({
      mode: "concern",
      reply: gravityAcknowledgement(weight),
      products: [],
      actions: [],
      agent: "Noah",
      bookingId: null,
      bookingIds: [],
      bookings: [],
      model: "concern",
      needsClarification: false,
      catalogueAvailable: true,
    });
  }

  const history: string[] = Array.isArray(body.history) ? body.history.slice(-6).filter((h: {role?:unknown;content?:unknown}) => h?.role === "user" && typeof h.content === "string").map((h: {content:string}) => h.content.slice(0,2000)) : [];
  // The town the customer is shopping in, so "the airport" can be resolved to a
  // real one. An area, never coordinates.
  const areaRaw = typeof body.location?.city === "string" ? body.location.city
    : typeof body.area === "string" ? body.area
    : "";
  const area = areaRaw.trim().slice(0, 80) || undefined;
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
      return jsonOk({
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
      });
    }

    const words = catalogueWords(context);
    const food = /dinner|meal|food|groc|eat|vegetable|braai/i.test(context);
    const scored = catalogue.map(p => ({ product: p, score: scoreProduct(words, p.name + " " + p.category) }));
    let matches = scored.filter(p => p.score > 0).sort((a,b) => b.score - a.score).map(p => p.product);
    let alternative = false;
    if (!matches.length && food) { matches = catalogue.filter(p => /groc|food/i.test(p.category)); alternative = true; }
    const constrained = /allerg|gluten.free|vegan|vegetarian|halal|kosher|nut.free/i.test(context);
    const products = constrained ? [] : matches.filter(p => !budgetCents || p.priceCents <= budgetCents).slice(0,6);
    let reply = products.length
      ? (alternative ? "I don’t have an exact match, but these grocery options are listed." : "I found these catalogue options.") + " Add items to your basket, adjust quantities, then review the total. This checkout is for delivery or collection; check collection arrangements with the merchant."
      : constrained ? "The catalogue doesn’t include verified dietary or allergen information. Please confirm your requirements with the merchant before choosing a product."
      : matches.length && budgetCents ? "No matching product fits that budget. Try a different item or adjust your budget."
      : actions.length ? "I can help you plan that service through the option below. Product checkout here is for catalogue purchases."
      : "I couldn’t find a matching product. Try a product name, groceries, beauty or fashion. I can only offer products currently listed.";
    if (!catalogue.length) reply = "There are no eligible products listed for checkout yet. Please try again after merchants add their products.";
    // Grief, illness or distress, on the path that has no model to instruct.
    // Only here: the reasoning path was already told about the moment in its own
    // instructions, and prefixing there would have Noah apologise twice.
    if (weight) reply = gravityAcknowledgement(weight) + " " + reply;
    return jsonOk({ reply, products, actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], model: "catalogue-search", needsClarification: !products.length, catalogueAvailable: true });
  } catch {
    return jsonOk({ reply: "The catalogue is unavailable right now. Please try again shortly; I haven’t created an order.", products: [], actions, bookingIds: [], model: "catalogue-search", catalogueAvailable: false });
  }
}

