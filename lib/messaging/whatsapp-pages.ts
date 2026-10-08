import { WHATSAPP_REPLY_LIMIT } from "@/lib/messaging/whatsapp";

/** Keep every step. MORE pages replace the provider sender's last-part truncation. */
export function whatsappPages(text: string): string[] {
  const pages: string[] = [];
  const limit = WHATSAPP_REPLY_LIMIT - 100;
  let rest = text.trim();
  while (rest.length > limit) {
    const window = rest.slice(0, limit + 1);
    const paragraph = window.lastIndexOf("\n\n");
    const line = window.lastIndexOf("\n");
    const at = paragraph > limit / 2 ? paragraph : line > limit / 2 ? line : limit;
    pages.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) pages.push(rest);
  return pages;
}

export function takeWhatsAppPages(pages: string[]) {
  // One intact page per turn cannot be shortened by the provider sender.
  const shown = pages.slice(0, 1);
  const remaining = pages.slice(1);
  if (remaining.length && shown.length) shown[shown.length - 1] += "\n\nReply MORE for the remaining details.";
  // The sender splits at the explicit part boundary without omitting the tail.
  return { text: shown.join("\n\n"), remaining };
}
