/** Conservative first-contact locale choice. Never inferred from a phone number or location.
 * Changing presentation language never authorizes a payment or a tool action.
 */
export type WelcomeLanguage = "en" | "zu" | "af";
export function welcomeLanguageFromMessage(message: string): WelcomeLanguage {
  const s = message.toLowerCase().normalize("NFKC").trim();
  if (/^(?:language\s*[:=-]?\s*)?(?:isizulu|zulu|sawubona(?:\s+noah|\s+nowww)?)\s*[.!?]*$/iu.test(s)) return "zu";
  if (/^(?:language\s*[:=-]?\s*)?(?:afrikaans|hallo(?:\s+noah|\s+nowww)?)\s*[.!?]*$/iu.test(s)) return "af";
  return "en";
}
