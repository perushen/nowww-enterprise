/** Exact conversational stop intents. A draft reset never authorizes cancellation of a placed resource. */
export function isNoahCancellationText(message: string): boolean {
  const text = message.trim().replace(/[.!]+$/, "").trim().replace(/^(?:(?:please|actually|noah)[, ]+)+/i, "");
  if (/^(?:start over|start again|reset (?:the |my )?(?:draft|plan|basket|cart|shopping task)|never mind|nevermind)$/i.test(text)) return true;
  if (/^(?:cancel|stop|forget|scrap)(?:\s+(?:that|it|this|(?:the|my) (?:draft|plan|basket|cart|order|ride|booking|shopping task|meal plan|curry|braai)))?$/i.test(text)) return true;
  return /^(?:stop|cancel)\s+(?:preparing|planning|making|working on)\s+(?:(?:the|my|this)\s+)?(?:curry|braai|meal|meal plan|shopping|shopping task|draft|basket|cart)$/i.test(text);
}
