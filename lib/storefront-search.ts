type SearchableProduct = { name: string; aisle?: string | null };

function tokens(value: string): string[] {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

/** Product names and aisle labels only: provenance notices are not inventory. */
export function filterStorefrontProducts<T extends SearchableProduct>(products: T[], query: string): T[] {
  const terms = tokens(query);
  if (!terms.length) return query.trim() ? [] : products;
  return products.filter(product => {
    const words = tokens(`${product.name} ${product.aisle ?? ""}`);
    // Prefixes support typing "chick"; they never match "rice" inside "price".
    return terms.every(term => words.some(word => word.startsWith(term)));
  });
}
