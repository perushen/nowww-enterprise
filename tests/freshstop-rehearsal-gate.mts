import assert from "node:assert/strict";
import test from "node:test";
import { localFreshStop } from "../lib/freshstop-pilot";

test("Neon fixtures require the dedicated runner, test mode and pinned database", () => {
  const original = process.env;
  const script = process.argv[1];
  const url = "postgresql://rehearsal_owner:fixture@ep-steep-queen-aqksrmox.c-8.us-east-1.aws.neon.tech/freshstop_rehearsal?sslmode=require";
  try {
    process.env = {
      NODE_ENV: "test", DATABASE_URL: url, ENTERPRISE_DEMO: "true", FRESHSTOP_FIXTURE: "true",
      FRESHSTOP_NEON_TEST: "br-snowy-rice-aqkkebpb",
    };
    assert.equal(localFreshStop(), false);
    process.argv[1] = "/app/scripts/neon-rehearsal/run.mjs";
    assert.equal(localFreshStop(), true);
    for (const changes of [
      { NODE_ENV: "production" }, { NODE_ENV: "development" }, { VERCEL_ENV: "preview" },
      { FRESHSTOP_FIXTURE: "false" }, { ENTERPRISE_DEMO: "false" }, { FRESHSTOP_NEON_TEST: "" },
      { DATABASE_URL: url.replace("ep-steep-queen", "ep-another") },
      { DATABASE_URL: url.replace("freshstop_rehearsal", "neondb") },
      { DATABASE_URL: url.replace("rehearsal_owner", "another_role") },
      { DATABASE_URL: url + "&host=elsewhere" }, { DATABASE_URL: url.replace("require", "disable") },
    ] as const) {
      const good = process.env;
      process.env = { ...good, ...changes };
      assert.equal(localFreshStop(), false);
      process.env = good;
    }
  } finally {
    process.env = original;
    process.argv[1] = script;
  }
});
