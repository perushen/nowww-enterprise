/**
 * Asking whether a message contains one of a list of everyday phrases.
 *
 * The safety check and the tone check put the same question to a sentence: does
 * it contain any of these phrases, as whole words, whatever the punctuation or
 * the shape of the apostrophe. Written out twice the two would drift, and they
 * are read together whenever something was missed -- so they share this.
 *
 * Deliberately a plain phrase match rather than a classifier. What it gives up
 * in subtlety it returns in being legible: anybody can read the list and say
 * what it will and will not catch, which is the property that matters when the
 * lists cover emergencies and grief.
 */

/**
 * A message reduced to lowercase words with single spaces, padded at both ends.
 *
 * The padding is what lets a phrase be matched with a space on either side, so
 * "not safe" does not fire on "cannot safely".
 */
export function normalise(text: string) {
  return " " + text.toLowerCase().replace(/[’']/g, "'").split(/[^a-z0-9'-]+/).filter(Boolean).join(" ") + " ";
}

/** Whether an already-normalised message contains a phrase as whole words. */
export function containsPhrase(normalised: string, phrase: string) {
  return normalised.includes(" " + normalise(phrase).trim() + " ");
}

/** Whether any of the phrases appears. */
export function matchesAny(normalised: string, phrases: readonly string[]) {
  return phrases.some((phrase) => containsPhrase(normalised, phrase));
}

/**
 * Removes phrases before matching, for idioms that carry an alarming word
 * innocently -- "my phone died", "emergency plumber", "dying to try it".
 */
export function stripPhrases(normalised: string, phrases: readonly string[]) {
  let cleaned = normalised;
  for (const phrase of phrases) cleaned = cleaned.split(" " + normalise(phrase).trim() + " ").join(" ");
  return cleaned;
}
