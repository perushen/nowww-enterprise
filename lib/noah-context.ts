/** Both text channels carry the same bounded, user-only conversation context. */
export const NOAH_MESSAGE_LIMIT = 2000;
// Multi-step recipes and corrections need more context than the model's six-turn
// prompt. Keep a separate bounded user-only history for deterministic planning.
export const NOAH_HISTORY_LIMIT = 24;

export function noahHistory(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && !!item.trim())
    .slice(-NOAH_HISTORY_LIMIT).map(item => item.slice(0, NOAH_MESSAGE_LIMIT));
}

export function webNoahHistory(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return noahHistory(value.flatMap(item => item?.role === "user" && typeof item.content === "string" ? [item.content] : []));
}

/** Only an explicitly named town is retained; shared GPS coordinates stay out of Noah's context. */
export function noahArea(message: string): string | undefined {
  const match = /\b(?:my (?:area|city|town) is|(?:i am|i'm|im) in|area:)\s+([\p{L}][\p{L} '\-]{1,79})/iu.exec(message);
  const area = match?.[1].split(/\s+(?:and|but|please|i need|i want|get|need|want)\b/i)[0].trim();
  if (!area || area.split(/\s+/).length > 5 || /\b(road|street|avenue|drive|lane|apartment|flat|suite)\b/i.test(area)) return undefined;
  return area;
}
