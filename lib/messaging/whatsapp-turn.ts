import { prisma } from "@/lib/prisma";
import { detectSafety, safetyResponse } from "@/lib/safety";
import { detectGravity, gravityAcknowledgement, GRAVITY_HAS_ROUTE } from "@/lib/tone";
import { invokeTool } from "@/lib/agent/contract";
import { AGENT_TOOLS } from "@/lib/agent/tools";
import { callerForNumber } from "@/lib/messaging/whatsapp-identity";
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
 *   3. Identity           who this number is, and whether they proved it
 *   4. Confirmation       a yes is matched to the offer it answers
 *   5. Tool               invokeTool, which re-checks role and confirmation
 *
 * Safety comes before identity on purpose. Somebody in trouble gets the right
 * answer whether or not the platform knows who they are.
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

export async function handleWhatsAppTurn(
  message: InboundMessage,
  /**
   * The tool registry, injectable so a test can supply its own and still run
   * the real `invokeTool` -- which is where the role and confirmation checks
   * live. Stubbing the invoker instead would test this file against a mock of
   * the exact logic that matters.
   */
  registry = AGENT_TOOLS,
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
    const answer = safetyResponse(risk);
    /**
     * The web surface renders the actions as buttons. WhatsApp gets them as
     * text, including the notice -- which exists so nobody believes help has
     * been sent on their behalf, and that matters more here, not less.
     */
    const lines = [
      answer.reply,
      ...answer.actions.map((a) =>
        a.kind === "call" ? `${a.label}: ${a.number} — ${a.detail}` : `${a.label} — ${a.detail}`,
      ),
      answer.notice,
    ];
    return { text: lines.filter(Boolean).join("\n\n"), acted: false };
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
   * Nothing is proposed yet. This is the seam where the concierge chooses a
   * tool from what was typed; until it is wired, the turn answers honestly
   * rather than guessing, because a wrong guess here spends somebody's money.
   */
  await remember(message, { clearPending: false });

  /**
   * Not every heavy message is an emergency, and the ones that are not still
   * must not be met with a cheerful introduction. Somebody typing "where is my
   * order, I have been waiting an hour" was being answered with "Hi, I'm Noah.
   * I can check your orders and what shops have" -- which is both tone-deaf and
   * no use to them.
   *
   * This only changes what is said. It claims nothing has been done, because on
   * this channel nothing has: the tool seam above is deliberately unwired.
   */
  const weight = detectGravity(text);

  if (!caller.identity) {
    const opening = weight ? gravityAcknowledgement(weight) : "Hi, I'm Noah.";
    return {
      text: `${opening} I don't recognise this number yet — sign up at nowww.co.za and I'll be able to help you here.`,
      acted: false,
    };
  }

  if (weight) {
    /**
     * The acknowledgement carries its own next step for the three contexts a
     * real operator can act on, so nothing is appended to those: a support
     * route followed by "ordering from here is coming shortly" is a roadmap
     * note stapled to a complaint. The rest get the honest alternative, because
     * somebody who mentioned a funeral and then asked for catering still wants
     * the catering.
     *
     * Not the verification prompt either. Asking a person whose order never
     * came to prove who they are before being heard is the wrong order of
     * business, and the support route does not need them verified.
     */
    const answer = gravityAcknowledgement(weight);
    return {
      text: GRAVITY_HAS_ROUTE.has(weight)
        ? answer
        : `${answer} You can order at nowww.co.za; ordering from here is coming shortly.`,
      acted: false,
    };
  }

  return {
    text: caller.mayAct
      ? "Hi, I'm Noah. I can check your orders and what shops have. Ordering from here is coming shortly."
      : "Hi, I'm Noah. I can check your orders and what shops have. " + needsVerifying(),
    acted: false,
  };
}

function needsVerifying(): string {
  return "To order or pay from WhatsApp I need to check it's really you first — I'll send a code.";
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
