/** Explicit compatibility facts for isolated suites whose subject is not intake.
 * These are synthetic rows, not reviewed operating policy. PostgreSQL tests
 * separately establish admission and lock behavior against actual persisted rows. */
export const openServiceIntakeFixture = {
  findMany: async ({ where }: { where: { scope: { in: readonly string[] } } }) =>
    ["GLOBAL", "RIDE", "PARCEL", "MERCHANT_DELIVERY", "MERCHANT_COLLECTION"]
      .filter(scope => where.scope.in.includes(scope))
      .map(scope => ({ scope, accepting: true, revision: 0 })),
};
