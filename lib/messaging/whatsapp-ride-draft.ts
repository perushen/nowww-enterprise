import { parseRideIntent, rideIntentHref, type RideIntent } from "@/lib/ride/intent";

/** Read-only WhatsApp ride planning: no geocoding, fare, General, booking or consent. */
export type WhatsAppRideDraft = RideIntent & { language?: "zu" | "af" };
export type WhatsAppRideReply = { reply: string; draft: WhatsAppRideDraft | null };

const START = /^(?:noah[\s,:-]*)?(?:(?:please|can you|could you)\s+)?(?:get me|find me|book me|book|request|i need|i want|i'd like|i would like|need|want|take me|drive me|pick me up|ngicela|ngifuna|neem my|(?:a\s+)?(?:taxi|ride|cab)\s+(?:from|to))\b/i;
const FOLLOW_UP_BLOCK = /\b(?:what|how|why|when|price|fare|cost|book|confirm|pay|cheapest|order|buy|cancel|cancellation|discount|refund)\b/i;

function languageOf(text: string): WhatsAppRideDraft["language"] {
  if (/\b(?:ngicela|ngifuna|itekisi)\b/i.test(text)) return "zu";
  if (/\b(?:neem my|taxirit)\b/i.test(text)) return "af";
  return undefined;
}

function say(draft: WhatsAppRideDraft, en: string, zu: string, af: string): string {
  return draft.language === "zu" ? zu : draft.language === "af" ? af : en;
}


function placeFollowUp(text: string): string | null {
  const trimmed = text.trim().replace(/^(?:pickup(?:\s+is)?|destination(?:\s+is)?|from|to|at)\s*[:,-]?\s+/i, "").replace(/\s+please[.!?]*$/i, "").trim();
  if (trimmed.length < 3 || trimmed.length > 160 || FOLLOW_UP_BLOCK.test(trimmed)) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N}\s,.'’\-&/#]*$/u.test(trimmed)) return null;
  return trimmed;
}

function review(draft: WhatsAppRideDraft, site: string): WhatsAppRideReply {
  const url = new URL(rideIntentHref(draft), site.replace(/\/$/, "") + "/");
  url.searchParams.set("source", "whatsapp");
  return {
    reply: say(
      draft,
      "I have the journey details:\nPickup: " + draft.pickup + "\nDestination: " + draft.destination +
        "\n\nNo live fare, General or availability has been checked, and no ride or payment has been requested. To verify both locations and review an actual quote: ",
      "Nansi imininingwane yohambo:\nIndawo yokulanda: " + draft.pickup + "\nIndawo oya kuyo: " + draft.destination +
        "\n\nAngikahloli imali yokugibela noma amaGeneral atholakalayo. Alukho uhambo olubhukhiwe futhi akukho nkokhelo eyenziwe. Hlola izindawo bese ucela intengo eqinisekisiwe: ",
      "Hier is jou ritbesonderhede:\nOptelplek: " + draft.pickup + "\nBestemming: " + draft.destination +
        "\n\nGeen werklike tarief of beskikbare General is nagegaan nie. Geen rit is bespreek of betaling gemaak nie. Bevestig die plekke en kry 'n geverifieerde kwotasie: ",
    ) + url.toString(),
    draft,
  };
}

function continueDraft(draft: WhatsAppRideDraft, site: string): WhatsAppRideReply {
  if (!draft.destination) return { reply: say(draft, "Where would you like to go? No ride has been requested.", "Uyaphi? Alukho uhambo olubhukhiwe.", "Waarheen wil jy gaan? Geen rit is bespreek nie."), draft };
  if (!draft.pickup) return { reply: say(draft, "Where should I pick you up? I have your destination as " + draft.destination + ". No ride has been requested.", "Ngikulande kuphi? Indawo oya kuyo: " + draft.destination + ". Alukho uhambo olubhukhiwe.", "Waar moet ek jou oplaai? Jou bestemming is " + draft.destination + ". Geen rit is bespreek nie."), draft };
  return review(draft, site);
}

/**
 * No mutation or quote here. The authenticated transport backend owns both.
 * Unrelated commerce, emergency and confirmation messages belong to the surrounding turn.
 */
export function nextWhatsAppRideTurn(
  text: string,
  prior: WhatsAppRideDraft | null | undefined,
  site: string,
): WhatsAppRideReply | null {
  const raw = text.trim();
  if (!raw || raw.length > 300) return null;
  if (prior && /^(?:cancel|stop|forget|clear)\s+(?:my\s+)?(?:ride|trip|taxi)(?:\s+request)?[.!?]*$/i.test(raw)) {
    return { reply: say(prior, "Ride planning cleared. No ride was booked or charged.", "Uhlelo lohambo lusuliwe. Alukho uhambo olubhukhiwe noma inkokhelo eyenziwe.", "Ritbeplanning is uitgevee. Geen rit is bespreek of betaal nie."), draft: null };
  }
  if (prior?.pickup && prior.destination && /^(?:book(?: it)?|confirm(?: it)?|pay|cheapest(?: one)?|how much|what(?:'s| is) the (?:fare|price)|fare|price)[.!?]*$/i.test(raw)) {
    const prepared = review(prior, site);
    const url = new URL(rideIntentHref(prior), site.replace(/\/$/, "") + "/");
    url.searchParams.set("source", "whatsapp");
    return { ...prepared, reply: say(
      prior,
      "I can't confirm a fare or book a General from this chat yet. Check actual availability and approve a verified quote using the secure link: ",
      "Angikwazi ukuqinisekisa intengo noma ukubhukha uGeneral kule ngxoxo okwamanje. Hlola ukutholakala bese uqinisekisa intengo kulesi sixhumanisi esivikelekile: ",
      "Ek kan nog nie 'n tarief bevestig of 'n General in hierdie gesprek bespreek nie. Gaan beskikbaarheid en 'n bevestigde kwotasie na via die veilige skakel: ",
    ) + url.toString() };
  }
  const newIntent = START.test(raw);
  const parsed = newIntent ? parseRideIntent(raw) : null;
  if (parsed) {
    const language = languageOf(raw);
    return continueDraft(language ? { ...parsed, language } : parsed, site);
  }
  // A new request about shopping or another subject must not be mistaken for a location.
  if (newIntent || !prior || (prior.pickup && prior.destination)) return null;
  const place = placeFollowUp(raw);
  if (!place) return null;
  const completed: WhatsAppRideDraft = prior.destination ? { ...prior, pickup: place } : { ...prior, destination: place };
  return continueDraft(completed, site);
}


/** WhatsApp pin coordinates are not geocoded, quoted, retained or sent in review links. */
export function nextWhatsAppRideLocation(
  location: { address?: string | null; name?: string | null },
  prior: WhatsAppRideDraft | null | undefined,
  site: string,
): WhatsAppRideReply | null {
  if (!prior) return null;
  if (prior.pickup) {
    return { draft: prior, reply: say(
      prior,
      "I received the pin, but your route hasn't changed. Tell me the destination in words, or ask for a new ride.",
      "Ngiyitholile indawo oyithumele. Uhambo alushintshile. Ngitshele indawo oya kuyo ngamagama.",
      "Ek het die ligging ontvang, maar die roete is nie verander nie. Tik jou bestemming of vra 'n nuwe rit.",
    ) };
  }
  const address = typeof location.address === "string" ? location.address.trim() : "";
  const name = typeof location.name === "string" ? location.name.trim() : "";
  const meaningful = address || (!/^(?:my location|current location|live location)$/i.test(name) ? name : "");
  const candidate = meaningful ? nextWhatsAppRideTurn(meaningful, prior, site) : null;
  if (candidate) return candidate;
  return { draft: prior, reply: say(
    prior,
    "I received your location pin, but I need a searchable street address or landmark before I can check a route. Where should I pick you up?",
    "Ngiyitholile indawo oyithumele, kodwa ngicela ikheli lomgwaqo noma indawo eyaziwayo engingayisesha. Ngikulande kuphi?",
    "Ek het jou ligging ontvang, maar ek het 'n soekbare straatadres of landmerk nodig. Waar moet ek jou oplaai?",
  ) };
}
