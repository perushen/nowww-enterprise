import type { Identity } from "@/lib/auth/identity";
import { invokeTool } from "@/lib/agent/contract";
import { AGENT_TOOLS } from "@/lib/agent/tools";

type ReadCommand = { kind: "recent" } | { kind: "one"; bookingId: string } | { kind: "invalid" };
const reference = /^[a-z0-9][a-z0-9_-]{0,99}$/i;

/** Exact read commands only; arbitrary conversation never becomes tool arguments. */
function command(message: string): ReadCommand | null {
  const text = message.trim().replace(/[?.!]+$/, "").replace(/^please\s+/i, "").trim();
  if (/^(?:(?:show|list|check)(?: me)?\s+(?:my\s+)?(?:recent\s+)?(?:orders|bookings)|my (?:recent )?(?:orders|bookings)|(?:track|check)(?: my)? (?:order|booking)|where is my (?:order|booking)|(?:my )?order status)$/i.test(text)) return { kind: "recent" };
  const match = /^(?:(?:track|check)(?: my)? (?:order|booking)|(?:my )?order status(?: for)?|status of (?:my )?(?:order|booking)|where is my (?:order|booking))\s+(.+)$/i.exec(text);
  if (!match) return null;
  const bookingId = match[1].replace(/^#/, "");
  return reference.test(bookingId) ? { kind: "one", bookingId } : { kind: "invalid" };
}

function row(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function orderLine(value: unknown): string | null {
  const order = row(value);
  if (!order || typeof order.bookingId !== "string" || !reference.test(order.bookingId)) return null;
  const status = typeof order.status === "string" && ["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED", "COMPLETED", "CANCELLED"].includes(order.status) ? order.status.replaceAll("_", " ").toLowerCase() : "unknown";
  const payment = typeof order.paymentStatus === "string" && ["UNPAID", "PENDING", "PAID", "FAILED", "REFUNDED", "TEST_PAID", "TEST_REFUNDED"].includes(order.paymentStatus) ? order.paymentStatus.toLowerCase() : "unknown";
  if(payment==="test_paid"||payment==="test_refunded")return `Order ${order.bookingId}: ${payment==="test_paid"?"test payment recorded; no real money or fulfilment":"test refund recorded; no real money was returned"}.`;
  // No merchant-supplied text, actor IDs, handover information or contact data.
  return `Order ${order.bookingId}: order status ${status}; payment status ${payment}.`;
}
function checkedAt() {
  return `Checked ${new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date())} SAST.`;
}

/** Identity comes from the server's resolver and stays in the existing tool context. */
export async function noahOrderRead(message: string, identity: Identity | null): Promise<string | null> {
  const read = command(message);
  if (!read) return null;
  if (read.kind === "invalid") return "Enter an order reference of up to 100 letters, numbers, underscores or hyphens, or ask to show my orders.";
  try {
    const result = await invokeTool(AGENT_TOOLS, read.kind === "one" ? "order_status" : "list_my_orders", read.kind === "one" ? { bookingId: read.bookingId } : { limit: 3 }, { identity, confirmed: false });
    if (!result.ok) {
      if (result.status === 401) return "Sign in to check your own orders.";
      if (result.status === 403) return "This account cannot use customer order lookup.";
      if (result.status === 404) return "I could not find that order in your account. Check the reference or ask to show my orders.";
      return "I could not check your orders right now. Try again later or open Orders.";
    }
    const data = row(result.data);
    if (read.kind === "one") {
      const line = orderLine(data);
      if (!line || data?.bookingId !== read.bookingId) return "I could not verify that order right now. Open Orders to check its status.";
      return `${line} ${checkedAt()} This read did not change the order or payment.`;
    }
    if (!data || !Array.isArray(data.orders)) return "I could not verify your recent orders right now. Open Orders to check.";
    const lines = data.orders.slice(0, 3).map(orderLine);
    if (lines.some(line => line === null)) return "I could not verify your recent orders right now. Open Orders to check.";
    return `${lines.length ? `Your recent orders:\n${lines.join("\n")}` : "No orders were found in your account."}\n${checkedAt()} This read did not change any order or payment.`;
  } catch {
    return "Order lookup is temporarily unavailable. I could not verify your order or payment status. Open Orders or try again later.";
  }
}
