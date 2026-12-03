import { redactNoahPrompt } from "./noah/privacy";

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

/** Read-only dialogue for resolving references, never identity, consent or tool authority. */
export type NoahDialogueTurn = { role: "user" | "assistant"; content: string };
export function noahDialogue(value: unknown): NoahDialogueTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: NoahDialogueTurn[] = value.flatMap(item => {
    if (!item || typeof item !== "object" || typeof item.content !== "string") return [];
    const role = item.role === "user" ? "user" : item.role === "assistant" || item.role === "agent" ? "assistant" : null;
    if (!role) return [];
    let content = redactNoahPrompt(item.content.trim()).slice(0, 6000);
    const encoder = new TextEncoder();
    while (encoder.encode(content).byteLength > 5500) content = content.slice(0, Math.floor(content.length * 5500 / encoder.encode(content).byteLength));
    return content ? [{ role, content } as NoahDialogueTurn] : [];
  }).slice(-12);
  // Leave room for the independent user-only constraint history and request envelope.
  const encoder = new TextEncoder();
  while (turns.length && encoder.encode(JSON.stringify(turns)).byteLength > 12_000) turns.shift();
  return turns;
}
