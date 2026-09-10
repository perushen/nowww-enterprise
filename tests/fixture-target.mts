import assert from "node:assert/strict";
import test from "node:test";
import { fixtureBaseUrl, assertFixtureDatabase } from "../scripts/fixture-target";

// The fixture scripts create fabricated accounts, orders and payments. They
// used to default to the production alias, so the flag that felt like a safety
// check was also the one that armed the thing it was protecting against.

function withEnv(patch: Record<string, string | undefined>, run: () => void) {
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(patch)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const clean = { SMOKE_BASE_URL: undefined, E2E_ALLOW_REMOTE: undefined, DATABASE_URL: undefined };

test("the default target is local, not production", () => {
  withEnv(clean, () => {
    assert.equal(fixtureBaseUrl(), "http://localhost:3000");
  });
});

test("production is refused outright, even with every flag set", () => {
  withEnv({ ...clean, E2E_ALLOW_REMOTE: "true" }, () => {
    for (const host of [
      "https://nowww-enterprise.vercel.app",
      "https://nowww.co.za",
      "https://www.nowww.co.za",
    ]) {
      assert.throws(() => fixtureBaseUrl(host), /never touch production|Refusing/i, host);
    }
  });
});

test("a remote target needs a deliberate second decision", () => {
  withEnv(clean, () => {
    assert.throws(() => fixtureBaseUrl("https://staging.example.test"), /E2E_ALLOW_REMOTE/);
  });
  withEnv({ ...clean, E2E_ALLOW_REMOTE: "true" }, () => {
    assert.equal(fixtureBaseUrl("https://staging.example.test"), "https://staging.example.test");
  });
});

test("local targets are allowed without ceremony", () => {
  withEnv(clean, () => {
    for (const target of [
      "http://localhost:3109",
      "http://127.0.0.1:3000",
      "http://dev.local:3000",
    ]) {
      assert.equal(fixtureBaseUrl(target), target);
    }
  });
});

test("a trailing slash does not create a second distinct target", () => {
  withEnv(clean, () => {
    assert.equal(fixtureBaseUrl("http://localhost:3000/"), "http://localhost:3000");
  });
});

test("a malformed target is refused rather than guessed at", () => {
  withEnv(clean, () => {
    assert.throws(() => fixtureBaseUrl("not a url"), /not a valid URL/);
  });
});

test("seeding a remote database needs the same deliberate decision", () => {
  withEnv({ ...clean, DATABASE_URL: "postgresql://user:pass@db.neon.tech/neondb" }, () => {
    assert.throws(() => assertFixtureDatabase(), /Refusing to write fixtures to the database/);
  });
  withEnv({ ...clean, DATABASE_URL: "postgresql://user:pass@db.neon.tech/neondb", E2E_ALLOW_REMOTE: "true" }, () => {
    assert.doesNotThrow(() => assertFixtureDatabase());
  });
});

test("a local database is allowed, and no database at all is not an error", () => {
  withEnv({ ...clean, DATABASE_URL: "postgresql://user:pass@localhost:5432/nowww" }, () => {
    assert.doesNotThrow(() => assertFixtureDatabase());
  });
  withEnv(clean, () => {
    assert.doesNotThrow(() => assertFixtureDatabase());
  });
});
