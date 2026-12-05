import type { CommerceProduct } from "./agent-commerce";
import type { CartItem } from "./store";
import type { CheckoutSpendLimit } from "./checkout-spend-limit";

type DraftLine = CommerceProduct & { quantity: number };
const goodsCategories = new Set(["food", "grocery", "groceries"]);
const safeId = /^[a-zA-Z0-9_-]{1,128}$/;
export const NOAH_CASH_REVIEW_PATH = "/order?fulfillment=delivery&from=noah-cash";

export function noahCashCapability(response: unknown): boolean {
  return !!response && typeof response === "object" && "cashLive" in response && response.cashLive === true;
}

export function noahCashBudget(raw: string): CheckoutSpendLimit | null {
  const match = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(raw.trim());
  if (!match) return null;
  const maximumCents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (maximumCents < 50 || maximumCents > 10_000_000) return null;
  return { maximumCents, inclusive: true, scope: "delivered" };
}

/** Only a display draft. The existing checkout server must reprice and authorize it. */
export function noahCashDraft(lines: readonly DraftLine[]): CartItem[] | null {
  if (!lines.length || lines.length > 20) return null;
  const vendorId = lines[0].vendorId;
  if (!safeId.test(vendorId)) return null;
  const ids = new Set<string>();
  const result: CartItem[] = [];
  for (const row of lines) {
    if (row.vendorId !== vendorId || !safeId.test(row.id) || ids.has(row.id) ||
      row.proposalOnly !== false || row.priceConfirmed !== true ||
      !goodsCategories.has(row.category.trim().toLowerCase()) ||
      !Number.isSafeInteger(row.priceCents) || row.priceCents < 50 ||
      !Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 20 ||
      !row.name.trim() || !row.merchant.trim()) return null;
    ids.add(row.id);
    result.push({ id: row.id, name: row.name, price: row.priceCents / 100, qty: row.quantity,
      vendor: row.merchant, vendorId, category: row.category });
  }
  return result;
}
