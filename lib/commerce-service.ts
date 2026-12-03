/** Canonical catalogue categories shared by quote and atomic inventory validation. */
export function commerceTypeForCategory(category: string): "GROCERY" | "BEAUTY" | "FASHION" | undefined {
  const categories: Record<string, "GROCERY" | "BEAUTY" | "FASHION"> = { grocery: "GROCERY", groceries: "GROCERY", food: "GROCERY", beauty: "BEAUTY", fashion: "FASHION" };
  return categories[category.trim().toLowerCase()];
}
