type BriefMessage = {role: "agent" | "user"; plan?: {takeaway?: unknown} | null; safety?: unknown};

/** A prior takeaway may remain visible while a follow-up is pending, but is
 * never actionable then and must not reappear after an unrelated reply. */
export function takeawayBriefIndex(messages: readonly BriefMessage[], pending: boolean): number {
  const last = messages.length - 1;
  const index = pending && messages[last]?.role === "user" ? last - 1 : last;
  const message = messages[index];
  return message?.role === "agent" && !message.safety && message.plan?.takeaway ? index : -1;
}
