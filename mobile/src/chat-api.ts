import { request } from "./driver-api";

/**
 * Chat, from the General's phone.
 *
 * This is where it matters most: the person standing at a locked gate has a
 * phone in their hand and the customer is upstairs. The web version needs a
 * browser tab left open; this does not.
 *
 * Everything here mirrors the server's own shapes. Nothing is invented locally —
 * whether a thread may be posted to is the server's answer, carried in
 * `canPost`, because a client that guesses will guess wrong the moment a job
 * changes hands.
 */

export type ChatMessage = {
  id: string;
  mine: boolean;
  senderType: string;
  kind: "TEXT" | "SYSTEM" | "CANNED";
  body: string;
  redacted: boolean;
  createdAt: string;
  readByThem?: boolean;
};

export type ChatSummary = {
  id: string;
  bookingId: string;
  kind: string;
  status: string;
  closesAt: string | null;
  lastMessageAt: string | null;
  unread: number;
  muted: boolean;
  counterpart: { displayName: string; actorType: string; presence: string } | null;
  preview: { body: string; kind: string; mine: boolean } | null;
  booking: { id: string; type: string; status: string; fulfillment: string };
};

export type ChatThread = {
  conversation: {
    id: string;
    bookingId: string;
    kind: string;
    status: string;
    closesAt: string | null;
    canPost: boolean;
    reason?: string;
    flagged: boolean;
  };
  me: { actorType: string; displayName: string; muted: boolean };
  counterpart: { displayName: string; actorType: string; presence: string; typing: boolean } | null;
  booking: { id: string; type: string; status: string; fulfillment: string };
  messages: ChatMessage[];
  nextBefore: string | null;
  hasMore: boolean;
  canned: { id: string; body: string }[];
  attachmentsEnabled: boolean;
  policy: string;
};

/**
 * What the send endpoint returns, for both a typed message and a quick reply.
 *
 * `notice` is the server telling the sender that contact details were removed
 * from what they wrote. A quick reply is our own text and never carries one, but
 * it is the same endpoint and the same shape — declaring it once keeps the two
 * calls interchangeable to a caller that only cares whether there is something
 * to show the sender.
 */
export type SendResult = { message: ChatMessage; notice?: string };

export const chatApi = {
  inbox: () => request<{ conversations: ChatSummary[] }>("/api/chat"),

  open: (bookingId: string, kind: "CUSTOMER_DRIVER" | "CUSTOMER_MERCHANT", signal?: AbortSignal) =>
    request<{ conversation: { id: string; kind: string; status: string } }>("/api/chat", {
      method: "POST",
      body: JSON.stringify({ bookingId, kind }),
      signal,
    }),

  thread: (id: string, before?: string | null) =>
    request<ChatThread>(`/api/chat/${id}${before ? `?before=${encodeURIComponent(before)}` : ""}`),

  send: (id: string, body: string) =>
    request<SendResult>(`/api/chat/${id}`, {
      method: "POST",
      body: JSON.stringify({ body }),
    }),

  /** A quick reply, chosen from the list the server offered for this role. */
  sendCanned: (id: string, cannedId: string) =>
    request<SendResult>(`/api/chat/${id}`, {
      method: "POST",
      body: JSON.stringify({ cannedId }),
    }),

  mark: (id: string, action: "read" | "typing" | "mute" | "unmute" | "block") =>
    request<{ ok: true }>(`/api/chat/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ action }),
    }),

  report: (id: string, reason: string, safety: boolean) =>
    request<{ case: { reference: string }; safetyNotice?: string }>(`/api/chat/${id}/report`, {
      method: "POST",
      body: JSON.stringify({ category: safety ? "SAFETY" : "OTHER", reason }),
    }),
};
