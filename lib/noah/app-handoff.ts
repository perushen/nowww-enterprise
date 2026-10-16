/** Navigation into existing authorized flows. These actions never execute a mutation. */
type Role = "USER" | "ADMIN" | "VENDOR" | "DRIVER";
export type NoahAppHandoff = { reply: string; actions: Array<{ type: string; title: string; notes: string; createBooking: false }> };
export function noahAppHandoff(message: string, role?: Role): NoahAppHandoff | null {
  const text = message.trim().replace(/^(?:please|noah)[,\s]+/i, "");
  if (!/^(?:open|show|take me to|go to|help me (?:with|change|update|cancel|report)|change|update|cancel|report|contact|view|check)\b/i.test(text)) return null;
  let action: [string, string, string] | undefined;
  if (/\b(?:driver|general) dashboard\b/i.test(text) && (role === "DRIVER" || role === "ADMIN")) action = ["OPEN_DRIVER", "Open General dashboard", "Review your offers, active assignment and earnings in your authorized dashboard."];
  else if (/\bmerchant dashboard\b|\bmy (?:store|catalogue|catalog)\b/i.test(text) && (role === "VENDOR" || role === "ADMIN")) action = ["OPEN_MERCHANT", "Open merchant dashboard", "Review orders and catalogue changes in your authorized dashboard."];
  else if (/\b(?:admin|operations|control room)\b/i.test(text) && role === "ADMIN") action = ["OPEN_OPERATIONS", "Open operations", "Use the operations controls to review the affected job and record any required reason."];
  else if (/\b(?:support|complaint|dispute|refund|problem|incident)\b/i.test(text)) action = ["OPEN_SUPPORT", "Open support", "Describe the issue and choose the relevant booking. A support request does not itself issue a refund."];
  else if (/\b(?:cancel|cancellation)\b.*\b(?:ride|booking|order|delivery)\b/i.test(text)) action = ["OPEN_ORDERS", "Choose your booking", "Open the affected booking and review any cancellation fee before confirming. Nothing has been cancelled here."];
  else if (/\b(?:my )?(?:orders|bookings|receipts|history)\b/i.test(text)) action = ["OPEN_ORDERS", "Open your orders", "Choose a booking to view its authoritative status, tracking and receipt."];
  else if (/\b(?:messages|chat|inbox)\b/i.test(text)) action = ["OPEN_MESSAGES", "Open messages", "Your authorized conversations are available in Messages."];
  else if (/\b(?:profile|account|saved (?:address|location)|preferences)\b/i.test(text)) action = ["OPEN_PROFILE", "Open your profile", "Review your account details and save any changes explicitly."];
  else if (/\b(?:rewards|points)\b/i.test(text)) action = ["OPEN_REWARDS", "Open rewards", "Check the current rewards and eligibility shown in your account."];
  if (!action) return null;
  return { reply: action[2], actions: [{ type: action[0], title: action[1], notes: "Continue in the app", createBooking: false }] };
}
