/** Minimize conversational data before an explicitly enabled external model. */
export function redactNoahPrompt(text:string):string{
 return text
  .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi,"[authorization removed]")
  // Do this before labelled credentials: consuming the first group of a spaced
  // card number would otherwise leave the remaining digits visible.
  .replace(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g,"[payment number removed]")
  .replace(/\b(?:card(?:\s+number)?|cvv|cvc|otp|pin|password|secret|(?:api[_ -]?)?token|api[_ -]?key)["']?\s*(?:(?::|=)\s*["']?|\bis\s+|\s+)[A-Za-z0-9._~+\/-]{3,}/gi,"[private credential removed]")
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,"[email removed]")
  .replace(/(?<!\w)(?:\+\d[\d ()-]{7,18}\d|0\d[\d ()-]{7,11}\d)(?!\w)/g,"[contact number removed]");
}

/** Public research uses a chosen town, never a precise position or credentials. */
export function coarseNoahArea(value:unknown):string|undefined{
 if(typeof value!=="string")return undefined;
 if(/[\u0000-\u001f\u007f]/.test(value))return undefined;
 const area=value.trim().replace(/\s+/g," ");
 if(area.length<2||area.length>80||!/^\p{L}[\p{L}\p{N} '\-]*$/u.test(area)||/\d{4}|\b(?:road|street|avenue|drive|lane|apartment|flat|suite|password|token|secret|pin|otp|cvv)\b/i.test(area)||redactNoahPrompt(area)!==area)return undefined;
 return area;
}
