export type RideIntent = { pickup: string; destination: string };

const tidy = (value: string) => value.trim().replace(/[.!?]+$/, "").replace(/\s+please$/i, "").trim().slice(0, 300);

/** Read natural-language endpoints only; never infer coordinates, availability, a price or booking consent. */
export function parseRideIntent(input: string): RideIntent | null {
  const text = input.trim().slice(0, 2000);
  if (!text || /\b(cancel|refund|history|don't|do not|groceries|sushi|toy|deliver|parcel)\b/i.test(text)) return null;

  const explicit = /\b(ride|taxi|cab|uber|lift|take me|drive me|pick me up|rit|taxirit|neem my|ngicela itekisi|ngifuna itekisi)\b/i.test(text);
  const address = /^\d+[a-z]?\s+.{2,}\b(street|st|road|rd|avenue|ave|drive|lane|way|boulevard|crescent)\b/i.test(text);
  const landmark = /^[\w .,'’-]+\b(airport|station|mall)\s*$/i.test(text);
  if (!explicit && !address && !landmark) return null;
  if (!explicit) return { pickup: "", destination: tidy(text) };

  // Preserve isiZulu locative spellings (eDurban, eScottburgh) for place review.
  // 'esuka ... iya ...' and 'eya ...' are everyday ride requests, not confirmations.
  const route = text.match(/\b(?:from|van|vanaf|kusuka|esuka)\s+(.+?)\s+(?:to|na|kuya|eya|iya)\s+(.+)$/i);
  if (route) return { pickup: tidy(route[1]), destination: tidy(route[2]) };

  const delimiters = [...text.matchAll(/\b(?:to|na|kuya|eya|iya)\s+/gi)];
  const to = delimiters.at(-1);
  if (to) return { pickup: "", destination: tidy(text.slice(to.index! + to[0].length)) };

  const from = text.match(/\b(?:from|van|vanaf|kusuka|esuka)\s+(.+)$/i);
  return { pickup: from ? tidy(from[1]) : "", destination: "" };
}

export function rideIntentHref(intent: RideIntent) {
  const params = new URLSearchParams();
  if (intent.pickup) params.set("pickup", intent.pickup);
  if (intent.destination) params.set("destination", intent.destination);
  params.set("source", "omnibar");
  return "/ride?" + params.toString();
}

export function parseParcelIntent(input: string): RideIntent | null {
  const text = input.trim().slice(0, 2000);
  if (!/\b(parcel|package|courier|pakkie|iphasela)\b/i.test(text) || /\b(cancel|refund|history|don't|do not|groceries|sushi|toy)\b/i.test(text)) return null;
  const route = /\b(?:from|van|vanaf|kusuka)\s+(.+?)\s+(?:to|na|kuya)\s+(.+)$/i.exec(text);
  if (route) return { pickup: tidy(route[1]), destination: tidy(route[2]) };
  const to = /\b(?:to|na|kuya)\s+(.+)$/i.exec(text);
  const from = /\b(?:from|van|vanaf|kusuka)\s+(.+)$/i.exec(text);
  return { pickup: from ? tidy(from[1]) : "", destination: to ? tidy(to[1]) : "" };
}

export function parcelIntentHref(intent: RideIntent) {
  const params = new URLSearchParams();
  if (intent.pickup) params.set("pickup", intent.pickup);
  if (intent.destination) params.set("destination", intent.destination);
  params.set("source", "omnibar");
  return "/delivery?" + params.toString();
}

export function promptHref(prompt: string) {
  const parcel = parseParcelIntent(prompt);
  if (parcel) return parcelIntentHref(parcel);
  const ride = parseRideIntent(prompt);
  return ride ? rideIntentHref(ride) : "/agent?prompt=" + encodeURIComponent(prompt.trim());
}
