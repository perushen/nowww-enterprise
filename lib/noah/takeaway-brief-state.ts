type BriefMessage = {role: "agent" | "user"; content?: string; plan?: {takeaway?: unknown} | null; safety?: unknown};

/** A prior takeaway may remain visible while a follow-up is pending, but is
 * never actionable then and must not reappear after an unrelated reply. */
export function takeawayBriefIndex(messages: readonly BriefMessage[], pending: boolean): number {
  const last = messages.length - 1;
  const index = pending && messages[last]?.role === "user" ? last - 1 : last;
  const message = messages[index];
  return message?.role === "agent" && !message.safety && message.plan?.takeaway ? index : -1;
}

const TAKEAWAY_REVISION = /^\s*(?:update this takeaway brief for (?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) people|(?:actually|make it) (?:for )?(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: people)?|(?:(?:skip|no|leave out) (?:cold )?drinks)|(?:show|see) (?:optional )?(?:cold )?drinks|(?:skip|no|leave out) burgers|(?:show|see) (?:optional )?burgers|add (?:a few |some )?burgers|(?:(?:new )?budget (?:is |of )?|under |at most )R\s*\d+(?:[.,]\d{1,2})?(?: delivered)?)[.?!\s]*$/i;
export const isTakeawayRevision=(text:string)=>TAKEAWAY_REVISION.test(text);

/** Only explicit revisions share the local reference. A new question clears it
 * as soon as it is sent, even while the previous brief is still visible. */
export function takeawayReferenceAnchor(messages:readonly BriefMessage[],pending:boolean):number {
  let index=takeawayBriefIndex(messages,pending);
  if(index<0) return -1;
  if(pending&&messages.length-1>index&&!isTakeawayRevision(messages.at(-1)?.content??"")) return -1;
  while(index>=2&&messages[index-1]?.role==="user"&&isTakeawayRevision(messages[index-1]?.content??"")&&
    takeawayBriefIndex(messages.slice(0,index-1),false)===index-2) index-=2;
  return index;
}

export function takeawayBudgetRevision(value:string,inclusive:boolean,delivered:boolean) {
  const amount=/^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!amount) return null;
  const cents=Number(amount[1])*100+Number((amount[2]??"").padEnd(2,"0"));
  if(cents>1_000_000_000) return null;
  const rand=(cents/100).toFixed(2);
  return { cents, text:`${inclusive?"At most":"Under"} R${rand}${delivered?" delivered":""}` };
}
