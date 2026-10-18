import assert from "node:assert/strict";

/** Disposable, explicitly named PostgreSQL only; never infer safety from a flag. */
export function assertIntegrationDatabaseTarget(connection = process.env.DATABASE_URL) {
  assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated integration database opt-in required");
  assert.notEqual(process.env.NODE_ENV, "production", "Integration fixtures are forbidden in production mode");
  const target = new URL(connection ?? "postgresql://localhost/missing");
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname), "Only loopback PostgreSQL is allowed");
  const name = process.env.NOWWW_INTEGRATION_DATABASE_NAME ?? "nowww_ci";
  assert.match(name, /^(?:nowww_ci|nowww_web_[0-9]{8})$/, "Explicit disposable integration database name required");
  assert.equal(target.pathname, `/${name}`, "Database must match the explicitly selected disposable target");
  return target;
}
