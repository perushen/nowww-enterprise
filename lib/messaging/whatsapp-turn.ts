import { prisma } from "@/lib/prisma";
import { detectSafety, safetyResponse } from "@/lib/safety";
import { invokeTool } from "@/lib/agent/contract";
import { AGENT_TOOLS } from "@/lib/agent/tools";
import { noahAvailable } from "@/lib/ai/noah";
import { appUrl } from "@/lib/env";
import { answerFromCatalogue } from "@/lib/noah-answer";
import { consume, POLICIES } from "@/lib/rate-limit";
import { EMERGENCY_LINE } from "@/lib/safety-notice";
import { callerForNumber } from "@/lib/messaging/whatsapp-identity";
import { noahForWhatsApp, safetyForWhatsApp, whatsappIntroduction } from "@/lib/messaging/whatsapp-noah";
import type { InboundMessage } from "@/lib/messaging/whatsapp-inbound";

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
 * WHAT NOAH DOES HERE, and it is deliberately the anonymous website's scope:
 * he finds what is listed, with our prices, and links to where it can be
 * reviewed and paid for. He reads nothing from the account a number may
 * match, and he never places an order. Who holds a number is not proved by
 * WhatsApp (see whatsapp-identity.ts), so account reads and ordering from the
 * chat wait on a decision about verifying it, rather than arriving by default.
 */

/** How long a proposal can wait for a yes. */
 const PENDING_MINUTES = 10;

 type TurnReply = {
  /** What to send back. Empty means deliberately nothing. */
  text: string;
  /** True when this turn changed something. For the audit trail. */
  acted: boolean;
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
): Promise<TurnReply> {
  const thread = await prisma.whatsAppThread.findUnique({ where: { phone: message.from } });

  /**
   * Meta redelivers whenever it is unsure the first attempt landed. Without
   * this, a redelivered "yes" confirms the same order a second time -- the
   * chat equivalent of the double payment the payout path used to allow.
   */
  if (thread?.lastMessageId === message.messageId) {
    return { text: "", acted: false };
  }

  const text = message.text.trim();

  /**
   * Before identity, before any model. Somebody describing an emergency gets
   * the emergency answer whether or not this platform can work out who they
   * are, and a model never sees the message at all.
   */
  const risk = detectSafety(text);
  if (risk) {
    await remember(message, { clearPending: true });
    // The same reply and numbers as the website, worded for a chat that has
    // no buttons -- see safetyForWhatsApp.
    return { text: safetyForWhatsApp(safetyResponse(risk)), acted: false };
  }

  // The same allowance as Noah on the website: tighter when every answer is a
  // billed call to the model. Counted per number, never per address -- every
  // delivery arrives from Meta.
  const allowance = consume(`whatsapp:${message.from}`, noahAvailable() ? POLICIES.externalAi : POLICIES.publicRead);
  if (!allowance.allowed) {
    const tell = consume(`whatsapp-notice:${message.from}`, SLOW_DOWN_NOTICE).allowed;
    return {
      text: tell ? `You're sending messages faster than I can answer. Give me ${wait(allowance.retryAfterSeconds)} and try again. ${EMERGENCY_LINE}` : "",
      acted: false,
    };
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
  await remember(message, { clearPending: false });
  const site = appUrl();

  if (GREETING.test(text)) return { text: whatsappIntroduction(site), acted: false };

  if (YES.test(text) || NO.test(text)) {
    return {
      text: "There's nothing waiting for a yes or no from you. Tell me what you need — for example \"bread and milk\" or \"a ride to the airport\".",
      acted: false,
    };
  }

  const answer = await ask({ message: text, history: [], channel: "whatsapp" });
  const body = noahForWhatsApp(answer, site);
  return { text: firstContact ? `Hi, I'm Noah from NOWWW.\n\n${body}` : body, acted: false };
}

function wait(seconds: number) {
  return seconds < 90 ? "a minute" : `${Math.ceil(seconds / 60)} minutes`;
}

function needsVerifying(): string {
  // Honest about today: nothing yet sends that check, so nothing promises it.
  return "To order or pay from WhatsApp I need to check it's really you first, and I can't do that here yet. You can order and pay on NOWWW.";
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
