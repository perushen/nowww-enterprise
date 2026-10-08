/** Both text channels carry the same bounded, user-only conversation context. */
export const NOAH_MESSAGE_LIMIT = 2000;
export const NOAH_HISTORY_LIMIT = 6;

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
  const match = /\b(?:my (?:area|city|town) is|(?:i am|i'm|im) in|area:)\s+(Cape Town|Johannesburg|Durban|Pretoria|Tshwane|Sandton|Soweto|Pietermaritzburg|Umhlanga|Gqeberha|Port Elizabeth|East London|Bloemfontein|Polokwane|Mbombela|Nelspruit|Centurion|Stellenbosch|George|Ballito|Richards Bay)\b/i.exec(message);
  return match?.[1];
}
