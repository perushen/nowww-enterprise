import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { CommerceError, commerceSelection, validateBasket, type CommerceProduct } from "@/lib/agent-commerce";
import { fitsNoahBudget, MEAT_WORDS, sameMerchant, mergeNoahConstraints, type NoahConstraints } from "@/lib/noah-constraints";
import { validateConstraints, productConstraintIssue } from "@/lib/product-evidence";

export type CartItem = { productId: string; quantity: number };
export type CartState = { userId: string; version: number; items: CartItem[]; constraints: NoahConstraints; sourceHash: string | null; committedCents: number };
export class CartConflict extends CommerceError {
  constructor() { super("Your basket changed on another screen or channel. Reload it and review the current items before continuing."); }
}
export function cartState(row: { userId: string; version: number; items: unknown; constraints: unknown; sourceHash: string | null; committedCents: number }): CartState {
  return { ...row, items: Array.isArray(row.items) && row.items.length ? validateBasket(row.items) : [], constraints: validateConstraints(row.constraints) };
}
export async function readCart(userId: string): Promise<CartState> {
  return cartState(await prisma.commerceCart.upsert({ where: { userId }, create: { userId }, update: {} }));
}
export function assertCartProducts(items: CartItem[], products: CommerceProduct[], constraints: NoahConstraints, extraCents = 0, committedCents = 0) {
  if (![extraCents, committedCents].every(c => Number.isSafeInteger(c) && c >= 0)) throw new CommerceError("The basket total needs review.");
  let total = extraCents + committedCents;
  for (const item of items) {
    const product = products.find(p => p.id === item.productId);
    if (!product || product.proposalOnly) throw new CommerceError("A selected item is no longer available to order. Review your basket.");
    if (product.stockRemaining != null && product.stockRemaining < item.quantity) throw new CommerceError("There is not enough stock for this quantity. Review your basket.");
    const merchant = constraints.merchant;
    if (merchant && (merchant.scope === "all" || MEAT_WORDS.test(product.name)) && !sameMerchant(product.merchant, merchant.name)) throw new CommerceError(`This selection must use ${merchant.name}. Review the merchant before continuing.`);
    const issue = productConstraintIssue(product, constraints);
    if (issue) throw new CommerceError(issue);
    total += product.priceCents * item.quantity;
  }
  if (constraints.invalidBudget) throw new CommerceError("Give a valid maximum amount in rand before continuing.");
  if (constraints.budget && !fitsNoahBudget(total, constraints.budget)) throw new CommerceError("The basket and quoted fees exceed your spending limit. Reduce the items or explicitly change the budget before continuing.");
  return total;
}
/** Compare-and-swap: neither a stale tab nor WhatsApp can silently overwrite a newer draft. */
export async function writeCart(userId: string, expectedVersion: number, input: unknown, options: { constraints?: unknown; sourceHash?: string; reset?: boolean } = {}): Promise<CartState> {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw new CartConflict();
  const items = Array.isArray(input) && !input.length ? [] : validateBasket(input);
  const current = await readCart(userId);
  if (current.version !== expectedVersion) throw new CartConflict();
  // Ordinary edits and omitted fields retain all hard constraints. Reset is an explicit authenticated new-basket action.
  const constraints = options.reset ? validateConstraints(options.constraints ?? {}) : options.constraints === undefined ? current.constraints : mergeNoahConstraints(current.constraints, validateConstraints(options.constraints));
  const committedCents = options.reset ? 0 : current.committedCents;
  const products = await commerceSelection(items.map(i => i.productId));
  assertCartProducts(items, products, constraints, 0, committedCents);
  const changed = await prisma.commerceCart.updateMany({ where: { userId, version: expectedVersion }, data: {
    items: items as Prisma.InputJsonValue, constraints: constraints as Prisma.InputJsonValue, sourceHash: options.sourceHash ?? (options.reset ? null : current.sourceHash), committedCents,
    version: { increment: 1 },
  } });
  if (!changed.count) throw new CartConflict();
  // Return the written version, not a later concurrent reader's state.
  return { userId, version: expectedVersion + 1, items, constraints, sourceHash: options.sourceHash ?? (options.reset ? null : current.sourceHash), committedCents };
}
export async function assertCartQuote(userId: string, version: number, items: CartItem[], totalCents: number, products: CommerceProduct[]) {
  const cart = await readCart(userId);
  if (cart.version !== version || items.some(item => !cart.items.some(line => line.productId === item.productId && line.quantity === item.quantity))) throw new CartConflict();
  const subtotal = items.reduce((sum, i) => sum + i.quantity * (products.find(p => p.id === i.productId)?.priceCents ?? 0), 0);
  assertCartProducts(cart.items, products, cart.constraints, totalCents - subtotal, cart.committedCents);
  return cart;
}
export async function consumeCart(tx: Prisma.TransactionClient, userId: string, version: number, items: CartItem[], totalCents: number) {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) throw new CommerceError("The order total needs review.");
  const row = await tx.commerceCart.findUnique({ where: { userId } });
  if (!row || row.version !== version) throw new CartConflict();
  const cart = cartState(row);
  if (items.some(item => !cart.items.some(line => line.productId === item.productId && line.quantity === item.quantity))) throw new CartConflict();
  const committedCents = cart.committedCents + totalCents;
  if (cart.constraints.invalidBudget || (cart.constraints.budget && !fitsNoahBudget(committedCents, cart.constraints.budget))) throw new CommerceError("This order exceeds the remaining spending limit.");
  const changed = await tx.commerceCart.updateMany({ where: { userId, version }, data: {
    items: cart.items.filter(line => !items.some(item => item.productId === line.productId)) as Prisma.InputJsonValue,
    committedCents, version: { increment: 1 },
  } });
  if (!changed.count) throw new CartConflict();
  return cart;
}
