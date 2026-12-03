import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Messages arriving from WhatsApp.
 *
 * Anyone can find this URL. The only thing separating a real customer from
 * somebody posting invented messages is the signature, so it is verified
 * against the raw body before a single field is read -- parsing first would
 * mean acting on a shape an attacker chose.
 */

export function whatsappInboundConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_APP_SECRET?.trim());
}

/**
 * Meta signs the exact bytes it sent, so the raw text is what must be hashed.
 * Re-serialising a parsed body changes key order and whitespace and the
 * signature stops matching, which reads as an attack rather than a bug.
 */
export function validWhatsAppSignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!secret || !header) return false;
  const match = /^sha256=([a-f0-9]{64})$/i.exec(header.trim());
  if (!match) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const actual = Buffer.from(match[1], "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * The handshake Meta performs when a webhook URL is first registered.
 *
 * It answers with the challenge only when the verify token matches, compared
 * in constant time: a token that leaks through timing is a webhook anyone can
 * claim.
 */
export function verificationChallenge(params: URLSearchParams): string | null {
  const token = process.env.WHATSAPP_VERIFY_TOKEN?.trim();
  if (!token) return null;
  if (params.get("hub.mode") !== "subscribe") return null;
  const sent = params.get("hub.verify_token") || "";
  const challenge = params.get("hub.challenge");
  if (!challenge) return null;
  const a = Buffer.from(token);
  const b = Buffer.from(sent);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return challenge;
}

export type InboundMessage = {
  /** The sender's number as WhatsApp reports it: digits, country code, no plus. */
  from: string;
  /** WhatsApp's id for this message. The idempotency key: deliveries repeat. */
  messageId: string;
  /** Plain text the person typed, or the title of a button they tapped. */
  text: string;
  /** True when this came from tapping a button rather than typing. */
  fromButton: boolean;
  timestamp: number;
  /**
   * A shared location pin. The fastest honest answer to "where are you?" in
   * an emergency, so it is read rather than dropped like other media.
   */
  location?: { lat: number; lng: number; name: string | null; address: string | null };
  /**
   * A voice note, photo, video or document: something a person sent meaning
   * something, which this cannot read. Kept so it can be answered -- silence
   * to a voice note reads as nobody being there, and somebody in trouble may
   * well send one. Its content is never fetched.
   */
  unreadable?: UnreadableKind;
};

/** What a person would call what they sent, for the reply that says it cannot be read. */
const UNREADABLE: Record<string, string> = {
  audio: "voice note", image: "photo", video: "video", document: "document",
};
export type UnreadableKind = "voice note" | "photo" | "video" | "document";

/**
 * The messages in one delivery, ignoring everything else.
 *
 * A single payload can carry several entries, several changes, and a mix of
 * messages and status receipts. Statuses are deliberately dropped: a read
 * receipt is not something to answer, and treating one as a message would have
 * Noah reply to himself.
 */
export type WhatsAppRouting = { phoneNumberId: string; businessAccountId?: string };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

// Some integrations serialize coordinates as strings. Empty values are missing
// data, while numeric zero is valid on the equator or prime meridian.
function coordinate(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value);
  return NaN;
}

/** Parse only messages for this deployment's number, even when an app owns several. */
function messageChanges(payload: unknown, routing?: WhatsAppRouting): Array<Record<string, unknown>> {
  const body = record(payload);
  if (body?.object !== "whatsapp_business_account" || !Array.isArray(body.entry)) return [];
  const values: Array<Record<string, unknown>> = [];
  for (const rawEntry of body.entry) {
    const entry = record(rawEntry);
    if (!entry || !Array.isArray(entry.changes)) continue;
    if (routing?.businessAccountId && entry.id !== routing.businessAccountId) continue;
    for (const rawChange of entry.changes) {
      const change = record(rawChange);
      const value = record(change?.value);
      if (!value) continue;
      if (routing && (change?.field !== "messages" ||
          !routing.phoneNumberId || record(value.metadata)?.phone_number_id !== routing.phoneNumberId)) continue;
      values.push(value);
    }
  }
  return values;
}

export function isWhatsAppDeliveryForNumber(payload: unknown, routing: WhatsAppRouting): boolean {
  return messageChanges(payload, routing).length > 0;
}

export function readInboundMessages(payload: unknown, routing?: WhatsAppRouting): InboundMessage[] {
  const out: InboundMessage[] = [];
  for (const value of messageChanges(payload, routing)) {
      for (const raw of Array.isArray(value.messages) ? value.messages : []) {
        if (!record(raw)) continue;
        const message = raw as {
          from?: unknown; id?: unknown; timestamp?: unknown; type?: unknown;
          text?: { body?: unknown };
          button?: { text?: unknown };
          location?: { latitude?: unknown; longitude?: unknown; name?: unknown; address?: unknown };
          interactive?: { button_reply?: { title?: unknown }; list_reply?: { title?: unknown } };
        };
        const from = typeof message.from === "string" ? message.from.replace(/[^\d]/g, "") : "";
        const messageId = typeof message.id === "string" ? message.id : "";
        if (!from || !messageId) continue;

        const fromButton =
          message.type === "button" || message.type === "interactive";
        const text =
          (typeof message.text?.body === "string" && message.text.body) ||
          (typeof message.button?.text === "string" && message.button.text) ||
          (typeof message.interactive?.button_reply?.title === "string" && message.interactive.button_reply.title) ||
          (typeof message.interactive?.list_reply?.title === "string" && message.interactive.list_reply.title) ||
          "";
        const lat = coordinate(message.location?.latitude);
        const lng = coordinate(message.location?.longitude);
        const location = message.type === "location" && Number.isFinite(lat) && Number.isFinite(lng) &&
          Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)
          ? {
              lat, lng,
              name: typeof message.location?.name === "string" ? message.location.name.slice(0, 200) : null,
              address: typeof message.location?.address === "string" ? message.location.address.slice(0, 200) : null,
            }
          : undefined;
        // A voice note, a photo, a video or a document is kept, marked, so the
        // sender can be told it cannot be read. Anything else without words --
        // a sticker, a reaction, an empty text -- is dropped rather than passed
        // on as an empty string, which would look to Noah like somebody
        // sending nothing. A location is kept.
        const unreadable = typeof message.type === "string" && Object.hasOwn(UNREADABLE, message.type) && !text.trim() && !location
          ? (UNREADABLE[message.type] as UnreadableKind)
          : undefined;
        if (!text.trim() && !location && !unreadable) continue;

        out.push({
          from,
          messageId,
          text: text.slice(0, 2000),
          fromButton,
          timestamp: Number(message.timestamp) || Math.floor(Date.now() / 1000),
          ...(location ? { location } : {}),
          ...(unreadable ? { unreadable } : {}),
        });
      }
  }
  return out;
}
