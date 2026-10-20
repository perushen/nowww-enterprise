/** Browser-safe contract. These switches never establish eligibility, an
 * approved service area, merchant agreement, payment or fulfilment success. */
export const SERVICE_INTAKE_SCOPES = ["GLOBAL", "RIDE", "PARCEL", "MERCHANT_DELIVERY", "MERCHANT_COLLECTION"] as const;
export type ServiceIntakeScope = typeof SERVICE_INTAKE_SCOPES[number];
export type ServiceIntakeDecision = { id: string; actorId: string; reason: string; revision: number; previousAccepting: boolean; accepting: boolean; at: string };
export type ServiceIntakeControl = { scope: ServiceIntakeScope; accepting: boolean; revision: number; reviewStatus: "UNREVIEWED" | "REVIEWED"; latestDecision: ServiceIntakeDecision | null };
export type ServiceIntakeSnapshot = { controls: ServiceIntakeControl[]; checkedAt: string };
export type ServiceIntakeMutation = { scope: ServiceIntakeScope; accepting: boolean; expectedRevision: number; reason: string };
export class ServiceIntakeValidationError extends Error {}
export function isServiceIntakeScope(value: unknown): value is ServiceIntakeScope { return typeof value === "string" && SERVICE_INTAKE_SCOPES.some(scope => scope === value); }
export function normalizedServiceIntakeScopes(scopes: readonly ServiceIntakeScope[]): ServiceIntakeScope[] {
  if (!Array.isArray(scopes) || !scopes.length || scopes.some(scope => !isServiceIntakeScope(scope))) throw new ServiceIntakeValidationError("Choose a supported service intake scope.");
  return SERVICE_INTAKE_SCOPES.filter(scope => scope === "GLOBAL" || scopes.includes(scope));
}
export function parseServiceIntakeMutation(raw: unknown): ServiceIntakeMutation {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ServiceIntakeValidationError("Send an intake decision as a JSON object.");
  const value = raw as Record<string, unknown>;
  if (Object.keys(value).some(key => !["scope", "accepting", "expectedRevision", "reason"].includes(key)) || !isServiceIntakeScope(value.scope) || typeof value.accepting !== "boolean" || !Number.isSafeInteger(value.expectedRevision) || Number(value.expectedRevision) < 0 || Number(value.expectedRevision) >= 2_147_483_647) throw new ServiceIntakeValidationError("Choose a supported scope, the intake switch and its current revision.");
  const reason = typeof value.reason === "string" ? value.reason.trim() : "";
  const length = Array.from(reason).length;
  if (length < 10 || length > 1000) throw new ServiceIntakeValidationError("Explain this intake decision in 10 to 1000 characters.");
  return { scope: value.scope, accepting: value.accepting, expectedRevision: Number(value.expectedRevision), reason };
}
export type ServiceIntakeEvaluation = { open: boolean; status: "OPEN" | "PAUSED" | "UNAVAILABLE"; reason: string };
/** The result contains fixed customer-safe copy only, never an operator reason. */
export function evaluateServiceIntake(scopes: readonly ServiceIntakeScope[], rows: unknown): ServiceIntakeEvaluation {
  const selected = normalizedServiceIntakeScopes(scopes);
  const unavailable = { open: false, status: "UNAVAILABLE" as const, reason: "New requests are temporarily unavailable. Check existing requests or contact Support." };
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row) || !isServiceIntakeScope(row.scope) || typeof row.accepting !== "boolean" || !Number.isSafeInteger(row.revision) || row.revision < 0 || row.revision > 2_147_483_647)) return unavailable;
  for (const scope of selected) {
    const matching = rows.filter(row => row && typeof row === "object" && !Array.isArray(row) && row.scope === scope);
    if (matching.length !== 1 || typeof matching[0].accepting !== "boolean" || !Number.isSafeInteger(matching[0].revision) || matching[0].revision < 0) return unavailable;
  }
  if (selected.some(scope => rows.some(row => row.scope === scope && row.accepting === false))) return { open: false, status: "PAUSED", reason: "New requests for this service are paused. Existing requests remain available in Orders." };
  return { open: true, status: "OPEN", reason: "New requests may be reviewed. Current service eligibility and availability still apply." };
}

/** Validate persisted operator state before displaying or acting on it. The
 * reconstructed DTO drops unrelated fields rather than trusting their claims. */
export function parseServiceIntakeSnapshot(raw: unknown): ServiceIntakeSnapshot {
  const invalid = () => new ServiceIntakeValidationError("Saved intake controls could not be verified. Read them again before making a change.");
  const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
  const revision = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 2_147_483_647;
  const text = (value: unknown, maximum: number): value is string => typeof value === "string" && value.trim().length > 0 && Array.from(value).length <= maximum;
  const timestamp = (value: unknown): value is string => typeof value === "string" && value.length <= 30 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
  if (!record(raw) || !timestamp(raw.checkedAt) || !Array.isArray(raw.controls) || raw.controls.length !== SERVICE_INTAKE_SCOPES.length) throw invalid();
  const seen = new Set<ServiceIntakeScope>(), decisions = new Set<string>();
  const controls = raw.controls.map((value): ServiceIntakeControl => {
    if (!record(value) || !isServiceIntakeScope(value.scope) || seen.has(value.scope) || typeof value.accepting !== "boolean" || !revision(value.revision)) throw invalid();
    seen.add(value.scope);
    if (value.reviewStatus === "UNREVIEWED") {
      if (value.revision !== 0 || value.latestDecision !== null) throw invalid();
      return { scope: value.scope, accepting: value.accepting, revision: value.revision, reviewStatus: "UNREVIEWED", latestDecision: null };
    }
    const decision = value.latestDecision;
    if (value.reviewStatus !== "REVIEWED" || value.revision === 0 || !record(decision) || !text(decision.id, 200) || decisions.has(decision.id) || !text(decision.actorId, 200) || !text(decision.reason, 1000) || Array.from(decision.reason.trim()).length < 10 || decision.revision !== value.revision || typeof decision.previousAccepting !== "boolean" || decision.accepting !== value.accepting || !timestamp(decision.at)) throw invalid();
    decisions.add(decision.id);
    return { scope: value.scope, accepting: value.accepting, revision: value.revision, reviewStatus: "REVIEWED", latestDecision: { id: decision.id, actorId: decision.actorId, reason: decision.reason, revision: value.revision, previousAccepting: decision.previousAccepting, accepting: value.accepting, at: decision.at } };
  });
  return { controls: SERVICE_INTAKE_SCOPES.map(scope => controls.find(control => control.scope === scope)!), checkedAt: raw.checkedAt };
}
