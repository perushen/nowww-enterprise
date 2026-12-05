import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  CONTROL_ROOM_SERVICES, URGENCIES, controlRoomEnabled, eligibility,
  type ControlRoomService, type Urgency,
} from "@/lib/control-room";
import {
  ControlRoomError, cancelByCustomer, customerCallsResponder, openCaseFor, quoteFor, requestHelp,
} from "@/lib/control-room-cases";
import { alertResponders, caseUpdateText } from "@/lib/control-room-notify";
import { findPlace, nameOfPlace } from "@/lib/geocode-server";
import { linkedUserId } from "@/lib/messaging/whatsapp-link";
import { formatZar } from "@/lib/utils";

/**
 * Control Room through Noah on WhatsApp: the same request as the website, one
 * question per message.
 *
 *   SOS → in danger? → how soon? → what help? → where? (a pin, or typed and
 *   confirmed) → safe to phone you? → anything to add? → the fee → YES
 *
 * Then, while the request is open: status updates arrive by themselves, and
 * CALL, CANCEL and STATUS work at any time.
 *
 * Every rule is the website's: this file only turns messages into the same
 * calls (`quoteFor`, `requestHelp`, ...), which check eligibility, coverage
 * and the fee on the server. It acts only for an account the number has been
 * linked to by code (see whatsapp-link.ts), never for a number alone.
 *
 * Every prompt opens with the official numbers, so somebody part-way through
 * is never one message away from them.
 */

export const OFFICIAL_SHORT = "In danger now? Call 10111 (police) or 10177 (ambulance) first.";
const STOP_HINT = "Reply STOP to stop at any time.";
const FLOW_MINUTES = 30;

const SERVICE_ORDER = Object.keys(CONTROL_ROOM_SERVICES) as ControlRoomService[];

type Draft = {
  kind: "control_room";
  step: "danger" | "urgency" | "service" | "where" | "confirm_place" | "talk" | "note" | "review";
  urgency?: Urgency;
  service?: ControlRoomService;
  lat?: number;
  lng?: number;
  place?: string | null;
  candidate?: { address: string; lat: number; lng: number };
  safeToTalk?: boolean;
  description?: string | null;
  maxFeeCents?: number;
};
type Confirming = { kind: "cancel_case"; caseId: string; reference: string };
type Flow = Draft | Confirming;

type Thread = { phone: string; userId: string | null; linkedAt: Date | null; flow: unknown; flowAt: Date | null } | null;

export type ControlRoomTurn = { handled: false } | { handled: true; text: string };

const START = /^\s*(sos|control room|request help|get help|private responder|responder)\b/i;
const STOP = /^\s*(stop|exit|quit|never ?mind)\s*[.!]*\s*$/i;
const YES = /^\s*(1|yes|y|yebo|ja|ok|okay|confirm|sure)\b/i;
const NO = /^\s*(2|no|n|nope)\b/i;

function freshFlow(thread: Thread): Flow | null {
  if (!thread?.flow || !thread.flowAt) return null;
  if (Date.now() - thread.flowAt.getTime() > FLOW_MINUTES * 60_000) return null;
  const flow = thread.flow as Flow;
  return flow.kind === "control_room" || flow.kind === "cancel_case" ? flow : null;
}

async function saveFlow(phone: string, flow: Flow | null) {
  await prisma.whatsAppThread.upsert({
    where: { phone },
    create: { phone, flow: flow ? (flow as object) : Prisma.DbNull, flowAt: flow ? new Date() : null },
    update: { flow: flow ? (flow as object) : Prisma.DbNull, flowAt: flow ? new Date() : null },
  });
}

const say = (...parts: Array<string | null | undefined | false>) => ({ handled: true as const, text: parts.filter(Boolean).join("\n\n") });

function servicesMenu() {
  return SERVICE_ORDER.map((id, i) => `${i + 1}. ${CONTROL_ROOM_SERVICES[id].label} — ${CONTROL_ROOM_SERVICES[id].detail}`).join("\n");
}

function prompt(step: Draft["step"], draft: Draft): string {
  switch (step) {
    case "danger": return say(OFFICIAL_SHORT, "Are you in immediate danger right now?\n1. Yes\n2. No", STOP_HINT).text;
    case "urgency": return say(OFFICIAL_SHORT, "How soon do you need help?\n1. Urgent — as soon as possible\n2. A safety concern — not an emergency").text;
    case "service": return say(
      draft.urgency === "IMMEDIATE" ? "Call 10111 or 10177 now if you can. I'll also ask a private responder." : OFFICIAL_SHORT,
      `What help do you need? Reply with the number.\n${servicesMenu()}`).text;
    case "where": return say(OFFICIAL_SHORT, "Where are you? Share your location: tap 📎 (or +), then Location, then Send your current location. Or type the address.").text;
    case "confirm_place": return say(`I found: ${draft.candidate?.address}.`, "1. That's right\nOr send your location pin, or type the address again.").text;
    case "talk": return say(OFFICIAL_SHORT, "Is it safe for the responder to phone you?\n1. Yes, they can call (your number stays private)\n2. No, don't call me").text;
    case "note": return say("Anything the responder should know? For example: grey car at the gate, second floor.\nReply with a short note, or 0 to skip.").text;
    default: return "";
  }
}

function reviewText(draft: Draft, quote: { maxFeeCents: number; minFeeCents: number; responders: number }) {
  const fee = quote.minFeeCents === quote.maxFeeCents
    ? formatZar(quote.maxFeeCents / 100)
    : `up to ${formatZar(quote.maxFeeCents / 100)} (you pay the accepting responder's fee, from ${formatZar(quote.minFeeCents / 100)})`;
  return say(
    [
      "Check this before I send it:",
      `• Help: ${CONTROL_ROOM_SERVICES[draft.service!].label} (${URGENCIES[draft.urgency!]})`,
      `• Where: ${draft.place ?? "your shared location"}`,
      `• Phone calls: ${draft.safeToTalk ? "allowed" : "not safe — they won't call"}`,
      draft.description ? `• Note: ${draft.description}` : null,
      `• Fee: ${fee}`,
    ].filter(Boolean).join("\n"),
    `It goes to ${quote.responders === 1 ? "the responder" : `${quote.responders} responders`} covering this area; the first to accept takes it.`,
    "Reply YES to request help, or NO to stop.",
  ).text;
}

/** Why this number cannot ask yet, and the one thing that fixes it. */
async function notYet(userId: string | null, site: string): Promise<ControlRoomTurn | null> {
  if (!controlRoomEnabled()) {
    return say("Control Room isn't available on WhatsApp yet.", "If anyone is in danger right now, call 10111 (police) or 10177 (ambulance).");
  }
  if (!userId) {
    return say(
      "If anyone is in danger right now, call 10111 (police) or 10177 (ambulance).",
      `To ask a private responder from WhatsApp, link this number to your NOWWW account first: sign in at ${site}/help/verify, tap “Link WhatsApp”, and send me the code it shows.`,
    );
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { idVerifiedAt: true, safetyTermsAcceptedAt: true } });
  const verdict = eligibility({ enabled: true, user });
  if (!verdict.ok) return say(verdict.message, `Finish it at ${site}/help/verify.`);
  return null;
}

async function statusOf(userId: string) {
  const open = await openCaseFor(userId);
  if (!open) return null;
  return (await caseUpdateText(open.id))?.text ?? null;
}

/**
 * One message, if it belongs to Control Room. Returns `{ handled: false }` for
 * everything else, which then goes to Noah as usual.
 */
export async function controlRoomTurn(input: {
  phone: string;
  text: string;
  location?: { lat: number; lng: number; name: string | null; address: string | null };
  thread: Thread;
  site: string;
}): Promise<ControlRoomTurn> {
  const { phone, location, site } = input;
  const text = input.text.trim();
  const userId = linkedUserId(input.thread);
  const flow = freshFlow(input.thread);

  // ---- confirming a cancellation -----------------------------------------
  if (flow?.kind === "cancel_case") {
    await saveFlow(phone, null);
    if (userId && /^\s*(yes|y|cancel)\b/i.test(text)) {
      try {
        await cancelByCustomer(userId, flow.caseId);
        // Said as it is: the request shows as cancelled on the responder's
        // dashboard. Nothing claims they were phoned.
        return say(`${flow.reference} is cancelled. It now shows as cancelled on the responder's screen.`, "If anyone is in danger, call 10111 or 10177.");
      } catch (err) {
        return say(err instanceof ControlRoomError ? err.message : "It could not be cancelled just now.", OFFICIAL_SHORT);
      }
    }
    return say(`${flow.reference} is still open.`, (await statusOf(userId ?? "")) ?? "");
  }

  // ---- putting a request together ---------------------------------------
  if (flow?.kind === "control_room") {
    if (STOP.test(text)) {
      await saveFlow(phone, null);
      return say("Stopped. Nothing was requested.", OFFICIAL_SHORT);
    }
    if (!userId) {
      await saveFlow(phone, null);
      return (await notYet(null, site))!;
    }
    return step(flow, { phone, text, location, userId, site });
  }

  // ---- starting ----------------------------------------------------------
  if (START.test(text)) {
    const blocked = await notYet(userId, site);
    if (blocked) return blocked;
    const status = await statusOf(userId!);
    if (status) return say(status);
    const draft: Draft = { kind: "control_room", step: "danger" };
    await saveFlow(phone, draft);
    return say(prompt("danger", draft));
  }

  // ---- an open request ---------------------------------------------------
  if (userId && /^\s*(call|cancel|status|update)\b/i.test(text)) {
    const open = await openCaseFor(userId);
    if (!open) return { handled: false };
    if (/^\s*call\b/i.test(text)) {
      try {
        const placed = await customerCallsResponder(userId, open.id);
        return say(placed.message);
      } catch (err) {
        return say(err instanceof ControlRoomError ? err.message : "The call could not be placed.", OFFICIAL_SHORT);
      }
    }
    if (/^\s*cancel\b/i.test(text)) {
      if (!["SUBMITTED", "ACCEPTED", "EN_ROUTE"].includes(open.status)) {
        return say("This request can't be cancelled now — the responder has arrived.", OFFICIAL_SHORT);
      }
      await saveFlow(phone, { kind: "cancel_case", caseId: open.id, reference: open.reference });
      return say(`Call off ${open.reference}? Reply YES to cancel it, or anything else to keep it.`);
    }
    return say((await statusOf(userId)) ?? "You have no open request.");
  }

  return { handled: false };
}

async function step(draft: Draft, ctx: { phone: string; text: string; location?: { lat: number; lng: number; name: string | null; address: string | null }; userId: string; site: string }): Promise<ControlRoomTurn> {
  const { phone, text, location, userId } = ctx;
  const next = async (d: Draft, s: Draft["step"]) => { const moved = { ...d, step: s }; await saveFlow(phone, moved); return say(prompt(s, moved)); };

  switch (draft.step) {
    case "danger":
      if (YES.test(text)) return next({ ...draft, urgency: "IMMEDIATE" }, "service");
      if (NO.test(text)) return next(draft, "urgency");
      return say(prompt("danger", draft));

    case "urgency":
      if (/^\s*1\b|urgent/i.test(text)) return next({ ...draft, urgency: "URGENT" }, "service");
      if (/^\s*2\b|concern/i.test(text)) return next({ ...draft, urgency: "CONCERN" }, "service");
      return say(prompt("urgency", draft));

    case "service": {
      const n = Number.parseInt(text, 10);
      const byNumber = Number.isInteger(n) && n >= 1 && n <= SERVICE_ORDER.length ? SERVICE_ORDER[n - 1] : null;
      const byName = SERVICE_ORDER.find((id) => text.toLowerCase().includes(CONTROL_ROOM_SERVICES[id].label.toLowerCase().split(" ")[0]));
      const service = byNumber ?? byName;
      if (!service) return say(prompt("service", draft));
      return next({ ...draft, service }, "where");
    }

    case "where":
    case "confirm_place": {
      if (location) {
        const place = location.address || location.name || (await nameOfPlace(location.lat, location.lng));
        const d: Draft = { ...draft, lat: location.lat, lng: location.lng, place: place ?? null, candidate: undefined };
        const moved = await next(d, "talk");
        return say(`Got your location${place ? `: ${place}` : ""}.`, moved.text);
      }
      if (draft.step === "confirm_place" && draft.candidate && YES.test(text)) {
        const { address, lat, lng } = draft.candidate;
        return next({ ...draft, lat, lng, place: address, candidate: undefined }, "talk");
      }
      const found = await findPlace(text);
      if (!found) return say("I couldn't find that place. Share your location pin instead: tap 📎 (or +), then Location.", OFFICIAL_SHORT);
      return next({ ...draft, candidate: found }, "confirm_place");
    }

    case "talk":
      if (YES.test(text)) return next({ ...draft, safeToTalk: true }, "note");
      if (NO.test(text)) return next({ ...draft, safeToTalk: false }, "note");
      return say(prompt("talk", draft));

    case "note": {
      const description = /^\s*(0|skip|no|none)\s*$/i.test(text) ? null : text.slice(0, 500);
      let quote;
      try {
        quote = await quoteFor(userId, { service: draft.service, lat: draft.lat, lng: draft.lng });
      } catch (err) {
        await saveFlow(phone, null);
        return say(err instanceof ControlRoomError ? err.message : "I couldn't check the fee just now.", OFFICIAL_SHORT);
      }
      if (!quote.available) {
        await saveFlow(phone, null);
        return say(quote.message, "Reply SOS to try a different kind of help.");
      }
      const d: Draft = { ...draft, description, maxFeeCents: quote.maxFeeCents, step: "review" };
      await saveFlow(phone, d);
      return say(reviewText(d, quote));
    }

    case "review": {
      if (NO.test(text)) {
        await saveFlow(phone, null);
        return say("Stopped. Nothing was requested.", OFFICIAL_SHORT);
      }
      if (!/^\s*(yes|y|yebo|ja|confirm)\b/i.test(text)) return say("Reply YES to request help, or NO to stop.");
      await saveFlow(phone, null);
      try {
        const created = await requestHelp(userId, {
          service: draft.service, urgency: draft.urgency, lat: draft.lat, lng: draft.lng,
          place: draft.place, description: draft.description, safeToTalk: draft.safeToTalk !== false,
          agreedFeeCents: draft.maxFeeCents,
        });
        await alertResponders(created.id).catch(() => null);
        return say(
          `Sent to responders near you. Your reference is ${created.reference}.`,
          "I'll message you as soon as one accepts. If nobody has within about a minute and a half, call 10111 or 10177 — I'll keep asking.",
          "Reply CANCEL if it's a false alarm, or STATUS for an update.",
        );
      } catch (err) {
        return say(err instanceof ControlRoomError ? err.message : "Your request could not be sent.", "Reply SOS to start again.", OFFICIAL_SHORT);
      }
    }
  }
}
