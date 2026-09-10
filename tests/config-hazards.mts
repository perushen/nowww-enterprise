import assert from "node:assert/strict";
import test from "node:test";
import { configHazards } from "../lib/env";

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

const clean = {
  DATABASE_URL: "postgresql://user:pass@db.invalid/app",
  SHADOW_DATABASE_URL: undefined,
  NOAH_QUOTE_SECRET: "0123456789012345678901234567890123",
  NEXT_PUBLIC_APP_URL: "https://nowww.example",
  VERCEL_ENV: undefined,
};

test("a correctly separated configuration reports no hazard", () => {
  withEnv(clean, () => assert.deepEqual(configHazards(), []));
});

test("a shadow database pointing at the live database is rejected", () => {
  withEnv({ ...clean, SHADOW_DATABASE_URL: clean.DATABASE_URL }, () => {
    const hazards = configHazards();
    assert.equal(hazards.length, 1);
    assert.match(hazards[0], /SHADOW_DATABASE_URL/);
  });
});

test("a separate shadow database is accepted", () => {
  withEnv({ ...clean, SHADOW_DATABASE_URL: "postgresql://user:pass@db.invalid/shadow" }, () => {
    assert.deepEqual(configHazards(), []);
  });
});

test("a short quote secret is reported", () => {
  withEnv({ ...clean, NOAH_QUOTE_SECRET: "too-short" }, () => {
    assert.equal(configHazards().length, 1);
  });
});

test("a local app origin is only a hazard in production", () => {
  withEnv({ ...clean, NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3109" }, () => {
    assert.deepEqual(configHazards(), []);
  });
  withEnv({ ...clean, NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3109", VERCEL_ENV: "production" }, () => {
    assert.equal(configHazards().length, 1);
  });
});
