import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { detectSafety, safetyResponse } from "@/lib/safety";
import { invokeTool } from "@/lib/agent/contract";
import { AGENT_TOOLS } from "@/lib/agent/tools";
import { noahAvailable } from "@/lib/ai/noah";
import { controlRoomEnabled } from "@/lib/control-room";
import { controlRoomTurn } from "@/lib/messaging/whatsapp-control-room";
import { linkCodeIn, linkedUserId, redeemLinkCode, unlinkNumber } from "@/lib/messaging/whatsapp-link";
import { appUrl } from "@/lib/env";
import { answerFromCatalogue } from "@/lib/noah-answer";
import { POLICIES } from "@/lib/rate-limit";
import { consumeShared } from "@/lib/rate-limit-store";
import { EMERGENCY_LINE } from "@/lib/safety-notice";
import { callerForNumber } from "@/lib/messaging/whatsapp-identity";
import { noahForWhatsApp, safetyForWhatsApp, whatsappIntroduction } from "@/lib/messaging/whatsapp-noah";
import { welcomeLanguageFromMessage } from "@/lib/messaging/whatsapp-welcome-language";
import { nextWhatsAppRideTurn, nextWhatsAppRideLocation, type WhatsAppRideDraft } from "@/lib/messaging/whatsapp-ride-draft";
import type { InboundMessage } from "@/lib/messaging/whatsapp-inbound";
import { noahArea, noahHistory, NOAH_MESSAGE_LIMIT } from "@/lib/noah-context";
import { createNoahReview, recentReviews, type NoahReview } from "@/lib/noah-review";
import { whatsappCommerceTurn, type WhatsAppCheckout } from "@/lib/messaging/whatsapp-commerce";
import { takeWhatsAppPages, whatsappPages } from "@/lib/messaging/whatsapp-pages";
import { whatsappOrderRead } from "@/lib/messaging/whatsapp-order-read";

/**
 * One turn of a WhatsApp conversation.
 *
 * THE ORDER IS THE DESIGN, and it is the same separation the web agent keeps:
 * a model decides what to ask for, and the tool contract decides whether it is
 * allowed. Nothing a model says about who it is talking to is believed.
 *
 *   1. Seen before        a redelivery is dropped before anything runs
 *   2. Safety             checked on the raw text, before a model or a tool
 *   3. Allowance          a number sending faster than a person types is slowed
 *   4. Identity           who this number is, and whether they proved it
 *   5. Confirmation       a yes is matched to the offer it answers
 *   6. Tool               invokeTool, which re-checks role and confirmation
 *   7. Noah               otherwise, the same catalogue answer as the website
 *
 * Safety comes before identity on purpose. Somebody in trouble gets the right
 * answer whether or not the platform knows who they are -- and before the
 * allowance, because nobody is ever told to wait before being given the
 * emergency numbers.
 *
 * Noah has the web text input's catalogue, planning and recipe capabilities.
 * Selection links remain read-only. Native checkout requires a linked account,
 * a fresh signed quote and explicit confirmation. A matched phone number grants no account privileges.
 */

/** How long a proposal can wait for a yes. */
 const PENDING_MINUTES = 10;

 type TurnReply = {
  /** What to send back. Empty means deliberately nothing. */
  text: string;
  /** True when this turn changed something. For the audit trail. */
  acted: boolean;
  /** Account-bound checkout replies must not survive unlinking or re-binding. */
  ownerUserId?: string;
};

const YES = /^(yes|yebo|ja|ok|okay|confirm|confirmed|do it|go ahead|place it|sure)\b/i;
const NO = /^(no|nope|cancel|stop|don'?t|nevermind|never mind)\b/i;

/** A message that is only a hello, or a question about what this is. */
const GREETING = /^(hi+|hello|hey|hallo|howzit|heita|sawubona|molo|dumela|good (morning|afternoon|evening)|help|menu|start|what can you do|who are you)[\s!.?,]*(noah|nowww)?[\s!.?]*$/i;

/**
 * Nobody is asked to wait when they write in, but a number sending faster than
 * a person types is either a loop or somebody running up the model's bill. It
 * is told once per window, not once per message, so the reply cannot become
 * the flood.
 */
const SLOW_DOWN_NOTICE = { limit: 1, windowMs: 300_000 };

/** Link codes tried per number. Six characters from 27 is 387 million codes; five tries in ten minutes. */
const LINK_ATTEMPTS = { limit: 5, windowMs: 600_000 };

/**
 * How long a message id is remembered as answered. Meta retries a delivery it
 * is unsure of for up to seven days, so a retry is recognised for that long.
 */
const SEEN = { limit: 1, windowMs: 7 * 86_400_000 };

/**
 * What Noah remembers of a conversation, so "make it for 10" can follow
 * "bobotie for 6": the customer's own last words to him, and only for as long
 * as a follow-up is plausibly about them. POPIA's rule is to keep what is
 * needed: the same six bounded user messages as the web, expiring after thirty
 * minutes without a turn. Phone/account data is never added to that context.
 */
const REMEMBERED_MINUTES = 30;
const MORE = /^(more|more please|next|continue|continue please|show more)[\s!.?]*$/i;

/** "I can't read that", said once in a while rather than once per photo. */
const UNREADABLE_NOTICE = { limit: 1, windowMs: 120_000 };

/**
 * A yes or a no and nothing else. With nothing waiting for an answer, only
 * this is answered as one: "ok, bread and milk please" is a request that
 * happens to start with "ok", and was being told there was nothing to confirm.
 */
const BARE_ANSWER = /^(yes|yebo|ja|ok|okay|confirm|confirmed|do it|go ahead|place it|sure|no|nope|cancel|stop|don'?t|nevermind|never mind)(\s+(please|thanks|thank you))?[\s!.]*$/i;

/**
 * A counter key for a phone number. The counters are shared across server
 * instances (the database), so that the link-code limit and the message
 * allowance hold however many instances answer; in-process counters let a
 * guesser or a flood reset them by landing on a new instance. Hashed, because
 * a counter row is no place for somebody's number.
 */
function numberKey(prefix: string, phone: string) {
  return `${prefix}:${createHash("sha256").update(phone).digest("hex").slice(0, 40)}`;
}

export type AskNoah = typeof answerFromCatalogue;

export async function handleWhatsAppTurn(
  message: InboundMessage,
  /**
   * The tool registry, injectable so a test can supply its own and still run
   * the real `invokeTool` -- which is where the role and confirmation checks
   * live. Stubbing the invoker instead would test this file against a mock of
   * the exact logic that matters.
   */
  registry = AGENT_TOOLS,
  /** Noah's catalogue answer, injectable for the same reason. */
  ask: AskNoah = answerFromCatalogue,
  /** The durable inbox already owns deduplication and ordering in this mode. */
  options: { durableInbox?: boolean } = {},
): Promise<TurnReply> {
  const thread = await prisma.whatsAppThread.findUnique({ where: { phone: message.from } });

  /**
   * Meta redelivers whenever it is unsure the first attempt landed. Without
   * this, a redelivered "yes" confirms the same order a second time -- the
   * chat equivalent of the double payment the payout path used to allow.
   */
  if (!options.durableInbox && thread?.lastMessageId === message.messageId) {
    return { text: "", acted: false };
  }
  /**
   * The check above only knows the latest message. A retry of an earlier one
   * -- "bread", then "milk", then Meta's second attempt at "bread" -- was
   * answered again, and two deliveries racing each other could both get past
   * it. So every id is also claimed once, atomically, in the shared counter.
   * Hashed, because a WhatsApp message id carries the sender's number inside it.
   */
  const seenKey = `whatsapp-seen:${createHash("sha256").update(message.messageId).digest("hex").slice(0, 40)}`;
  if (!options.durableInbox && !(await consumeShared(seenKey, SEEN)).allowed) {
    return { text: "", acted: false };
  }

  const text = message.text.trim();
  const site = appUrl();

  /**
   * A voice note or a photo. It cannot be read, and its content is never
   * fetched, but it is answered: silence reads as nobody being there. The
   * emergency line goes with it, because somebody in trouble may well have
   * spoken rather than typed.
   */
  if (message.unreadable && !text) {
    await remember(message, { clearPending: false });
    const tell = (await consumeShared(numberKey("whatsapp-unreadable", message.from), UNREADABLE_NOTICE)).allowed;
    return {
      text: tell ? `I can only read typed messages, so I couldn't open that ${message.unreadable}. Please type what you need. ${EMERGENCY_LINE}` : "",
      acted: false,
    };
  }

  /**
   * Linking this number to an account, with a code the customer was shown
   * while signed in. Checked first because it is unambiguous, and bounded,
   * because a code is worth guessing.
   */
  const code = linkCodeIn(text);
  if (code) {
    await remember(message, { clearPending: true });
    if (!(await consumeShared(numberKey("whatsapp-link", message.from), LINK_ATTEMPTS)).allowed) {
      return { text: "Too many codes tried. Wait ten minutes, then get a fresh code on NOWWW.", acted: false };
    }
    const linked = await redeemLinkCode(message.from, code);
    return {
      text: linked
        ? `Linked to ${linked.firstName ? `${linked.firstName}'s` : "your"} NOWWW account. Reply BASKET or CHECKOUT to review an order. ${controlRoomEnabled() ? "For a private responder, reply SOS. " : ""} Reply UNLINK at any time to undo this.`
        : "That code didn't work. Codes last ten minutes and work once — get a fresh one on NOWWW and send it again.",
      acted: Boolean(linked),
    };
  }
  if (/^\s*unlink\s*$/i.test(text)) {
    await remember(message, { clearPending: true });
    await unlinkNumber(message.from);
    return { text: "Unlinked. This number no longer acts for your NOWWW account.", acted: true };
  }

  /**
   * Control Room, when this message belongs to it: asking for help, or
   * CALL, CANCEL and STATUS on an open request. A request part-way through is
   * continued even if the words would trip the safety check below -- somebody
   * describing an intruder while asking for security is already on the
   * emergency path, and every one of its prompts carries the official numbers.
   */
  const controlRoom = await controlRoomTurn({ phone: message.from, text, location: message.location, thread, site });
  if (controlRoom.handled) {
    await remember(message, { clearPending: true });
    return { text: controlRoom.text, acted: false };
  }

  /**
   * Before identity, before any model. Somebody describing an emergency gets
   * the emergency answer whether or not this platform can work out who they
   * are, and a model never sees the message at all.
   */
  const risk = detectSafety(text);
  if (risk) {
    await remember(message, { clearPending: true });
    // The same reply and numbers as the website, worded for a chat that has
    // no buttons -- see safetyForWhatsApp. Control Room is offered after
    // them, never before, and only to a linked account.
    const offer = controlRoomEnabled() && linkedUserId(thread) ? "\n\nFor a private responder near you as well, reply SOS." : "";
    return { text: safetyForWhatsApp(safetyResponse(risk)) + offer, acted: false };
  }

  // The same allowance as Noah on the website: tighter when every answer is a
  // billed call to the model. Counted per number, never per address -- every
  // delivery arrives from Meta.
  const allowance = await consumeShared(numberKey("whatsapp", message.from), noahAvailable() ? POLICIES.externalAi : POLICIES.publicRead);
  if (!allowance.allowed) {
    const tell = (await consumeShared(numberKey("whatsapp-notice", message.from), SLOW_DOWN_NOTICE)).allowed;
    return {
      text: tell ? `You're sending messages faster than I can answer. Give me ${wait(allowance.retryAfterSeconds)} and try again. ${EMERGENCY_LINE}` : "",
      acted: false,
    };
  }

  // This ordinary task uses the same owner-scoped read tools as the web. It
  // neither consumes a pending confirmation nor sends private state to a model.
  const orderRead = await whatsappOrderRead({ text, phone: message.from, thread, site });
  if (orderRead.handled) {
    await remember(message, { clearPending: false });
    return { text: orderRead.text, acted: false, ...(orderRead.ownerUserId ? { ownerUserId: orderRead.ownerUserId } : {}) };
  }

  if (!thread?.pendingTool) {
    const commerce = await whatsappCommerceTurn({ message, thread, site });
    if (commerce.handled) {
      await remember(message, { clearPending: false });
      return { text: commerce.text, acted: commerce.acted, ownerUserId: commerce.ownerUserId };
    }
  }

  const caller = await callerForNumber(message.from);

  // ---- answering a proposal --------------------------------------------
  const pendingFresh =
    thread?.pendingTool &&
    thread.pendingAt &&
    Date.now() - thread.pendingAt.getTime() < PENDING_MINUTES * 60_000;

  if (pendingFresh && NO.test(text)) {
    await remember(message, { clearPending: true });
    return { text: "Cancelled. Nothing was ordered.", acted: false };
  }

  if (pendingFresh && (YES.test(text) || message.fromButton)) {
    /**
     * A confirmation is only a confirmation if it can name what it confirms,
     * which is why the offer is read from the thread rather than rebuilt. And
     * it still goes through invokeTool with the caller's real role, so a yes
     * cannot authorise something the caller was never allowed to ask for.
     */
    if (!caller.mayAct) {
      await remember(message, { clearPending: true });
      return { text: needsVerifying(), acted: false };
    }
    // Read before the write that clears it. Reading afterwards happens to work
    // against a detached Prisma result and not against a live row, which is a
    // difference worth not depending on.
    const offer = {
      tool: thread!.pendingTool,
      args: thread!.pendingArgs ?? {},
      summary: thread!.pendingSummary ?? "",
    };
    const result = await invokeTool(
      registry,
      offer.tool,
      offer.args,
      { identity: caller.identity, confirmed: true },
    );
    await remember(message, { clearPending: true });
    return {
      text: result.ok
        ? `Done. ${offer.summary}`.trim()
        : `That didn't go through: ${result.reason}`,
      acted: result.ok,
    };
  }

  /**
   * Nothing is waiting for an answer, so this is a request, and Noah answers it
   * the way he answers on the website. The phone number goes nowhere near the
   * model: only the words do, and only when the owner has switched reasoning on.
   */
  const firstContact = !thread;
  const state = rememberedState(thread);
  if (message.location && !text) {
    const ridePin = nextWhatsAppRideLocation(message.location, state.rideDraft, site);
    if (ridePin) {
      await saveNoahState(message.from, { ...state, rideDraft: ridePin.draft ?? undefined, remaining: [] });
      await remember(message, { clearPending: false });
      return { text: ridePin.reply, acted: false };
    }
    await remember(message, { clearPending: false });
    return { text: "Thanks. I only use a location while you're asking for help — reply SOS to ask a private responder.", acted: false };
  }
  const welcomeLanguage = welcomeLanguageFromMessage(text);
  if (GREETING.test(text) || welcomeLanguage !== "en") {
    await remember(message, { clearPending: false });
    return { text: whatsappIntroduction(site, { controlRoom: controlRoomEnabled(), language: welcomeLanguage }), acted: false };
  }

  // A ride draft's "confirm" must produce an honest review reminder, not a
  // generic yes/no error. Existing checkout and approval gates run above.
  const reviewingRide = Boolean(state.rideDraft?.pickup && state.rideDraft.destination);
  if (BARE_ANSWER.test(text) && !(reviewingRide && /^confirm(?:ed)?[!.?]*$/i.test(text))) {
    await remember(message, { clearPending: false });
    return {
      text: "There's nothing waiting for a yes or no from you. Tell me what you need — for example \"bread and milk\" or \"a ride to the airport\".",
      acted: false,
    };
  }

  if (MORE.test(text)) {
    const page = takeWhatsAppPages(state.remaining ?? []);
    await saveNoahState(message.from, { ...state, remaining: page.remaining });
    await remember(message, { clearPending: false });
    return { text: page.text || "That's the full answer. Tell me what you'd like to change, or ask a new question.", acted: false };
  }
  if (/^(start over|new request|reset)[\s!.?]*$/i.test(text)) {
    await saveNoahState(message.from, state.checkout?.bookingId ? { checkout: state.checkout } : {});
    await remember(message, { clearPending: false });
    return { text: "Let's start fresh. Tell me what you need, your budget and your city.", acted: false };
  }
  if (text.length > NOAH_MESSAGE_LIMIT) {
    await remember(message, { clearPending: false });
    return { text: "Enter a request of up to 2,000 characters.", acted: false };
  }

  // The website sends Noah the customer's earlier messages with each one; a
  // chat has to remember them. Without this, "make it for 10" after "bobotie
  // for 6" was searched for as products on its own.
  const ridePlan = nextWhatsAppRideTurn(text, state.rideDraft, site);
  if (ridePlan) {
    // A read-only draft must never invoke booking or payment.
    await saveNoahState(message.from, { ...state, rideDraft: ridePlan.draft ?? undefined, remaining: [] });
    await remember(message, { clearPending: false });
    return { text: ridePlan.reply, acted: false };
  }

  const history = noahHistory(state.history ?? (state.said ? [state.said] : []));
  const area = noahArea(text) ?? state.area;
  const answer = await ask({ message: text, history, channel: "whatsapp", ...(area ? { area } : {}) });
  const draft = createNoahReview(answer);
  const reviewUrl = draft ? `${site.replace(/\/$/, "")}/agent/review?proposal=${draft.token}` : undefined;
  const instructions = draft ? "\n\nTo continue here, reply BASKET for numbered items, ADD 1 or SET 1 TO 2, then CHECKOUT." : "";
  const page = takeWhatsAppPages(whatsappPages(noahForWhatsApp(answer, site, reviewUrl) + instructions));
  // A failed model/database call must not overwrite the context needed by a retry.
  await saveNoahState(message.from, {
    ...(state.checkout?.bookingId && state.checkout.userId === linkedUserId(thread) ? { checkout: state.checkout } : {}),
    said: text, history: noahHistory([...history, text]), ...(area ? { area } : {}),
    reviews: [...recentReviews(state.reviews), ...(draft ? [draft.review] : [])].slice(-3),
    // Only the token hash belongs in stored proposal data. A very long answer
    // must not stash a second copy of its bearer link in continuation pages.
    remaining: page.remaining.map(part => reviewUrl ? part.replaceAll(reviewUrl, "the selection link in Noah's first reply") : part),
  });
  await remember(message, { clearPending: false });
  return { text: firstContact ? `Hi, I'm Noah from NOWWW.\n\n${page.text}` : page.text, acted: false };
}

function wait(seconds: number) {
  return seconds < 90 ? "a minute" : `${Math.ceil(seconds / 60)} minutes`;
}

function needsVerifying(): string {
  // Never grant the generic tool privileges from a matched phone number.
  return `I need to check it is really you for this action. Link your signed-in nowww account first: ${appUrl()}/whatsapp. Send the LINK code here, then reply CHECKOUT.`;
}

/** The customer's last words to Noah, while they are recent enough to follow on from. */
type NoahState = { said?: string; history?: string[]; area?: string; reviews?: NoahReview[]; remaining?: string[]; checkout?: WhatsAppCheckout; rideDraft?: WhatsAppRideDraft };
function rememberedState(thread: { flow?: unknown; flowAt?: Date | null } | null): NoahState {
  const flow = thread?.flow as (NoahState & { kind?: unknown }) | null | undefined;
  if (flow?.kind !== "noah" || !thread?.flowAt) return {};
  if (Date.now() - thread.flowAt.getTime() > REMEMBERED_MINUTES * 60_000) return flow.checkout?.bookingId ? { checkout: flow.checkout } : {};
  return flow;
}

/**
 * Kept in the thread's `flow`, which a Control Room request also uses. That is
 * deliberate: while a request is being put together every message goes to it
 * and none to Noah, and starting one replaces this, which is the right thing
 * to forget.
 */
async function saveNoahState(phone: string, state: NoahState) {
  const flow = { ...state, kind: "noah" };
  await prisma.whatsAppThread.upsert({
    where: { phone },
    create: { phone, flow, flowAt: new Date() },
    update: { flow, flowAt: new Date() },
  });
}

async function remember(message: InboundMessage, opts: { clearPending: boolean }) {
  const cleared = opts.clearPending
    ? { pendingTool: null, pendingArgs: undefined, pendingAt: null, pendingSummary: null }
    : {};
  await prisma.whatsAppThread.upsert({
    where: { phone: message.from },
    create: { phone: message.from, lastMessageId: message.messageId },
    update: { lastMessageId: message.messageId, ...cleared },
  });
}

/** Offer something consequential and wait for a yes. */
export async function proposeAction(input: {
  phone: string;
  tool: string;
  args: unknown;
  summary: string;
}) {
  await prisma.whatsAppThread.upsert({
    where: { phone: input.phone },
    create: {
      phone: input.phone, pendingTool: input.tool,
      pendingArgs: input.args as object, pendingAt: new Date(), pendingSummary: input.summary,
    },
    update: {
      pendingTool: input.tool, pendingArgs: input.args as object,
      pendingAt: new Date(), pendingSummary: input.summary,
    },
  });
}
