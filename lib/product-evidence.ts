import { ValidationError, only } from "@/lib/validate";
import { type NoahConstraints } from "@/lib/noah-constraints";

export const ALLERGENS = ["peanut", "tree-nut", "milk", "egg", "soy", "wheat", "gluten", "sesame", "fish", "shellfish"] as const;
export type Evidence = { verified: true; reference: string; claims: string[]; freeFrom: string[]; expiresAt: string };
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ValidationError("Use structured constraint details.");
  return value as Record<string, unknown>;
};
export function validateConstraints(value: unknown): NoahConstraints {
  const raw = object(value); only(raw, ["budget", "invalidBudget", "merchant", "dietary"]);
  const result: NoahConstraints = {};
  if (raw.budget !== undefined) {
    const b = object(raw.budget); only(b, ["maximumCents", "inclusive", "currency"]);
    if (!Number.isSafeInteger(b.maximumCents) || (b.maximumCents as number) < 0 || (b.maximumCents as number) > 1_000_000_000 || typeof b.inclusive !== "boolean" || b.currency !== "ZAR") throw new ValidationError("Use a valid rand spending limit.");
    result.budget = b as NoahConstraints["budget"];
  }
  if (raw.invalidBudget !== undefined) {
    if (typeof raw.invalidBudget !== "boolean") throw new ValidationError("Invalid budget constraint.");
    result.invalidBudget = raw.invalidBudget;
  }
  if (raw.merchant !== undefined) {
    const m = object(raw.merchant); only(m, ["name", "scope"]);
    if (typeof m.name !== "string" || !m.name.trim() || m.name.length > 100 || !["meat", "all"].includes(String(m.scope))) throw new ValidationError("Choose a valid required merchant.");
    result.merchant = { name: m.name.trim(), scope: m.scope as "meat" | "all" };
  }
  if (raw.dietary !== undefined) {
    const d = object(raw.dietary); only(d, ["halal", "vegan", "vegetarian", "avoid", "unresolved"]);
    for (const key of ["halal", "vegan", "vegetarian", "unresolved"]) if (d[key] !== undefined && typeof d[key] !== "boolean") throw new ValidationError("Invalid dietary requirement.");
    if (d.avoid !== undefined && (!Array.isArray(d.avoid) || d.avoid.length > ALLERGENS.length || d.avoid.some(a => !(ALLERGENS as readonly unknown[]).includes(a)))) throw new ValidationError("Choose supported allergens or ask for clarification.");
    result.dietary = d as NoahConstraints["dietary"];
  }
  return result;
}
/** Only the server's reviewed catalogue record can create this public evidence summary. */
export function publicEvidence(value: unknown, now = Date.now()): Evidence | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const v = value as Record<string, unknown>;
  if (v.schemaVersion !== 1 || typeof v.reviewedBy !== "string" || !v.reviewedBy || typeof v.verifiedAt !== "string" || !Number.isFinite(Date.parse(v.verifiedAt)) || Date.parse(v.verifiedAt) > now || typeof v.expiresAt !== "string" || !Number.isFinite(Date.parse(v.expiresAt)) || Date.parse(v.expiresAt) <= now || typeof v.reference !== "string" || !v.reference.trim() || !Array.isArray(v.claims) || !Array.isArray(v.freeFrom)) return;
  if (v.claims.some(c => !["halal", "vegan", "vegetarian"].includes(String(c))) || v.freeFrom.some(a => !(ALLERGENS as readonly unknown[]).includes(a))) return;
  return { verified: true, reference: v.reference, claims: v.claims as string[], freeFrom: v.freeFrom as string[], expiresAt: v.expiresAt };
}
export function productConstraintIssue(product: { name: string; dietaryEvidence?: Evidence }, constraints: NoahConstraints, now = Date.now()): string | null {
  const d = constraints.dietary;
  if (!d) return null;
  if (d.unresolved) return "I cannot verify that dietary requirement from the current catalogue. Tell me the specific requirement so we can check suitable alternatives; I haven't prepared a basket.";
  const claims = [d.halal ? "halal" : "", d.vegan ? "vegan" : "", d.vegetarian ? "vegetarian" : ""].filter(Boolean);
  if (!claims.length && !d.avoid?.length) return null;
  if (!evidenceCovers(product, claims, d.avoid ?? [], now)) return "A selected product lacks current, product-specific evidence for your dietary requirements. I haven't substituted or certified it. Ask for a verified alternative.";
  return null;
}
export function evidenceCovers(product: { dietaryEvidence?: Evidence }, claims: string[], avoid: string[] = [], now = Date.now()) {
  const e = product.dietaryEvidence;
  return Boolean(e?.verified && Number.isFinite(Date.parse(e.expiresAt)) && Date.parse(e.expiresAt) > now && claims.every(c => e.claims.includes(c) || c === "vegetarian" && e.claims.includes("vegan")) && avoid.every(a => e.freeFrom.includes(a)));
}
