import { parseRideIntent, rideIntentHref, type RideIntent } from "@/lib/ride/intent";

/** Read-only WhatsApp ride planning: no geocoding, fare, General, booking or consent. */
export type WhatsAppRideDraft = RideIntent;
export type WhatsAppRideReply = { reply: string; draft: WhatsAppRideDraft | null };

const START = /^(?:noah[\s,:-]*)?(?:(?:please|can you|could you)\s+)?(?:get me|find me|book me|book|request|i need|i want|i'd like|i would like|need|want|take me|drive me|pick me up|ngicela|ngifuna|neem my|(?:a\s+)?(?:taxi|ride|cab)\s+(?:from|to))\b/i;
const FOLLOW_UP_BLOCK = /\b(?:what|how|why|when|price|fare|cost|book|confirm|pay|cheapest|order|buy|cancel|cancellation|discount|refund)\b/i;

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
    reply: "I have the journey details:\nPickup: " + draft.pickup + "\nDestination: " + draft.destination +
      "\n\nNo live fare, General or availability has been checked, and no ride or payment has been requested. To verify both locations and review an actual quote: " + url.toString(),
    draft,
  };
}

function continueDraft(draft: WhatsAppRideDraft, site: string): WhatsAppRideReply {
  if (!draft.destination) return { reply: "Where would you like to go? No ride has been requested.", draft };
  if (!draft.pickup) return { reply: "Where should I pick you up? I have your destination as " + draft.destination + ". No ride has been requested.", draft };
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
    return { reply: "Ride planning cleared. No ride was booked or charged.", draft: null };
  }
  if (prior?.pickup && prior.destination && /^(?:book(?: it)?|confirm(?: it)?|pay|cheapest(?: one)?|how much|what(?:'s| is) the (?:fare|price)|fare|price)[.!?]*$/i.test(raw)) {
    const prepared = review(prior, site);
    return { ...prepared, reply: "I can't confirm a fare or book a General from this chat yet. Please use the secure review link to check live availability and approve a verified quote.\n" + prepared.reply.split("quote: ")[1] };
  }
  const newIntent = START.test(raw);
  const parsed = newIntent ? parseRideIntent(raw) : null;
  if (parsed) return continueDraft(parsed, site);
  // A new request about shopping or another subject must not be mistaken for a location.
  if (newIntent || !prior || (prior.pickup && prior.destination)) return null;
  const place = placeFollowUp(raw);
  if (!place) return null;
  const completed: WhatsAppRideDraft = prior.destination ? { ...prior, pickup: place } : { ...prior, destination: place };
  return continueDraft(completed, site);
}
