import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { CommerceProduct } from "@/lib/agent-commerce";
import type { NoahConstraints } from "@/lib/noah-constraints";
import type { MealPlan, PlanRecipe } from "@/lib/meal-plans";

export const NOAH_REVIEW_TTL = 30 * 60_000;
export type ReviewItem = { productId: string; quantity: number };
export type NoahReview = {
  constraints?: NoahConstraints;
  hash: string;
  expiresAt: number;
  items: ReviewItem[];
  recipes: PlanRecipe[];
  notes: string[];
  missing: MealPlan["missing"];
};

/** Read-only catalogue selection. No phone, identity, address or quote is put in the link. */
export function createNoahReview(answer: {
  constraints?: NoahConstraints;
  products?: Array<{ id?: string; proposalOnly?: boolean }>;
  plan?: MealPlan;
}, now = Date.now()): { token: string; review: NoahReview } | null {
  if (answer.plan?.constraintIssue) return null;
  const items = new Map<string, ReviewItem>();
  for (const store of answer.plan?.stores ?? []) {
    if (store.proposalOnly) continue;
    for (const item of store.items) {
      items.set(item.productId, { productId: item.productId, quantity: Math.min(20, Math.max(1, Math.ceil(item.quantity))) });
    }
  }
  for (const product of answer.products ?? []) {
    // Search results are choices, not an instruction to buy every result.
    if (product.id && !product.proposalOnly && !items.has(product.id)) items.set(product.id, { productId: product.id, quantity: 0 });
  }
  if (!items.size) return null;
  const token = randomBytes(32).toString("hex");
  return { token, review: {
    ...(answer.plan?.constraints ?? answer.constraints ? { constraints: answer.plan?.constraints ?? answer.constraints } : {}),
    hash: reviewHash(token), expiresAt: now + NOAH_REVIEW_TTL,
    items: [...items.values()].slice(0, 60),
    recipes: answer.plan?.recipes ?? [], notes: answer.plan?.notes ?? [], missing: answer.plan?.missing ?? [],
  } };
}

export function reviewHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function recentReviews(value: unknown, now = Date.now()): NoahReview[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is NoahReview => !!item && typeof item.hash === "string" &&
    item.expiresAt > now && Array.isArray(item.items)).slice(-3);
}

/** A guessed/expired link cannot enumerate a conversation or expose account data. */
export async function findNoahReview(token: string, now = Date.now()): Promise<NoahReview | null> {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = reviewHash(token);
  const thread = await prisma.whatsAppThread.findFirst({
    where: { OR: [0, 1, 2].map(index => ({ flow: { path: ["reviews", String(index), "hash"], equals: hash } })) },
    select: { flow: true },
  });
  const flow = thread?.flow as { reviews?: unknown } | undefined;
  return recentReviews(flow?.reviews, now).find(review => review.hash === hash) ?? null;
}

/** Re-read eligibility and prices on arrival. Checkout rechecks them again when quoting. */
export function resolveNoahReview(review: NoahReview, catalogue: CommerceProduct[]) {
  const byId = new Map(catalogue.filter(product => !product.proposalOnly).map(product => [product.id, product]));
  const groups = new Map<string, { vendorId: string; merchant: string; products: CommerceProduct[]; initialItems: ReviewItem[] }>();
  let unavailable = 0;
  for (const item of review.items) {
    const product = byId.get(item.productId);
    if (!product) { unavailable++; continue; }
    const group = groups.get(product.vendorId) ?? { vendorId: product.vendorId, merchant: product.merchant, products: [], initialItems: [] };
    group.products.push(product);
    if (item.quantity > 0) group.initialItems.push(item);
    groups.set(product.vendorId, group);
  }
  return { groups: [...groups.values()], unavailable };
}
