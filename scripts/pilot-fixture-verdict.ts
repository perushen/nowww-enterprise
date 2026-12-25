/** A synthetic scorecard is never a commercial release decision. */
export type FixtureGate = {
  id: string;
  category: "blocker" | "pilot" | "nice" | "skipped";
  title: string;
  ok: boolean;
  detail: string;
};

/** Critical synthetic observations cannot disappear when a prerequisite is absent. */
const REQUIRED = [
  "health.http", "health.db", "health.ready", "health.admin_lock",
  "health.payments", "health.live_notify", "sec.stats", "sec.users", "sec.anon_bookings", "pay.providers",
  "flow.register_customer", "flow.register_general", "flow.approve_general",
  "flow.online", "flow.quote", "flow.ride", "flow.otp_issued", "flow.pay",
  "flow.pay_claimable", "flow.accept", "flow.otp_gate", "flow.complete",
  "merch.register", "merch.approve", "merch.catalogue", "merch.order",
  "merch.pay", "merch.ack", "notify.customer", "notify.general", "notify.merchant",
  "db.ride", "db.order", "payouts.none_stuck",
] as const;

export function evaluateFixtureVerdict(gates: readonly FixtureGate[]) {
  const blockerFailures = gates.filter(g => g.category === "blocker" && g.ok !== true);
  const pilotFailures = gates.filter(g => g.category === "pilot" && g.ok !== true);
  // This one is always outside a fixture script's remit. It remains visible
  // in the scorecard; all other skipped evidence means the rehearsal is incomplete.
  const skipped = gates.filter(g => g.category === "skipped" && g.id !== "health.verified");
  const counts = new Map<string, number>();
  for (const gate of gates) counts.set(gate.id, (counts.get(gate.id) ?? 0) + 1);
  const duplicate = [...counts].filter(([, n]) => n > 1).map(([id]) => id);
  const missing = REQUIRED.filter(id => !gates.some(g =>
    g.id === id && g.category === "blocker" && g.ok === true));
  const incomplete = missing.length > 0 || skipped.length > 0 || duplicate.length > 0 || pilotFailures.length > 0;
  const status = blockerFailures.length ? "FIXTURE_BLOCKED" :
    incomplete ? "FIXTURE_INCOMPLETE" : "FIXTURE_CHECKS_PASSED_UAT_REQUIRED";
  return { status, exitCode: status === "FIXTURE_CHECKS_PASSED_UAT_REQUIRED" ? 0 : 1,
    missing, duplicate, blockerFailures, pilotFailures, skipped };
}
