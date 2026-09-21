import assert from "node:assert/strict";
import test from "node:test";

/**
 * The single most dangerous function in this codebase.
 *
 * `isLocalDemoAllowed()` gates three separate things: demo payments (an order
 * settles without money), demo identities (a caller becomes a user without
 * signing in), and — combined with two other conditions — a public admin
 * surface. If it ever returns true where real people are transacting, all three
 * open at once.
 *
 * It was written correctly and nothing tested it. This is that test: the whole
 * truth table rather than the happy path, because the failure that matters is
 * not "demo does not work locally", it is "demo works in production".
 *
 * The three conditions are deliberately redundant. VERCEL_ENV is set on every
 * Vercel deployment including preview, so that condition alone would hold even
 * if NODE_ENV were wrong — which is the realistic accident, since a misbuilt
 * preview can carry NODE_ENV=development.
 */

const { isLocalDemoAllowed } = await import("../lib/auth/demo-policy.js");

/** Restore whatever the runner set, so ordering between files cannot leak. */
function withEnv(patch: Record<string, string | undefined>, fn: () => void) {
  const keys = ["NODE_ENV", "VERCEL_ENV", "ENTERPRISE_DEMO"];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  try {
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test("demo is allowed only locally, opted in, and off any deployment", () => {
  withEnv({ NODE_ENV: "development", VERCEL_ENV: undefined, ENTERPRISE_DEMO: "true" }, () => {
    assert.equal(isLocalDemoAllowed(), true, "a local developer who opted in cannot use demo mode");
  });
  withEnv({ NODE_ENV: "test", VERCEL_ENV: undefined, ENTERPRISE_DEMO: "true" }, () => {
    assert.equal(isLocalDemoAllowed(), true, "the test runner cannot use demo mode");
  });
});

test("production refuses demo however loudly it is asked", () => {
  for (const vercel of [undefined, "production", "preview", "development"]) {
    withEnv({ NODE_ENV: "production", VERCEL_ENV: vercel, ENTERPRISE_DEMO: "true" }, () => {
      assert.equal(
        isLocalDemoAllowed(),
        false,
        `NODE_ENV=production with VERCEL_ENV=${vercel} and the opt-in set allowed demo`,
      );
    });
  }
});

test("any Vercel deployment refuses demo even if NODE_ENV says development", () => {
  // The realistic accident: a preview build carrying a development NODE_ENV.
  // This is the condition that saves it, and it is why three are used.
  for (const vercel of ["production", "preview", "development"]) {
    for (const node of ["development", "test"]) {
      withEnv({ NODE_ENV: node, VERCEL_ENV: vercel, ENTERPRISE_DEMO: "true" }, () => {
        assert.equal(
          isLocalDemoAllowed(),
          false,
          `NODE_ENV=${node} on VERCEL_ENV=${vercel} allowed demo`,
        );
      });
    }
  }
});

test("demo is off unless explicitly opted into, and 'true' is the only yes", () => {
  for (const flag of [undefined, "", "false", "1", "yes", "TRUE", "True", " true"]) {
    withEnv({ NODE_ENV: "development", VERCEL_ENV: undefined, ENTERPRISE_DEMO: flag }, () => {
      assert.equal(
        isLocalDemoAllowed(),
        false,
        `ENTERPRISE_DEMO=${JSON.stringify(flag)} was treated as an opt-in`,
      );
    });
  }
});

test("an unrecognised NODE_ENV is not a local environment", () => {
  // Fails closed on the unknown rather than open.
  for (const node of [undefined, "", "staging", "preview", "prod", "Development"]) {
    withEnv({ NODE_ENV: node, VERCEL_ENV: undefined, ENTERPRISE_DEMO: "true" }, () => {
      assert.equal(isLocalDemoAllowed(), false, `NODE_ENV=${JSON.stringify(node)} allowed demo`);
    });
  }
});

test("the settlement path refuses a demo payment when the policy refuses", async () => {
  // The policy returning false is only useful if the money path honours it.
  const { markBookingPaid } = await import("../lib/payments.js");
  await new Promise<void>((resolve, reject) => {
    withEnv({ NODE_ENV: "production", VERCEL_ENV: "production", ENTERPRISE_DEMO: "true" }, () => {
      markBookingPaid({ bookingId: "any", mode: "demo" })
        .then(() => reject(new Error("a demo settlement was accepted in production")))
        .catch((err: Error) => {
          assert.match(err.message, /Demo payments disabled/);
          resolve();
        });
    });
  });
});

test("and the provider list never offers demo when the policy refuses", async () => {
  const { availablePaymentProviders } = await import("../lib/payments.js");
  withEnv({ NODE_ENV: "production", VERCEL_ENV: "production", ENTERPRISE_DEMO: "true" }, () => {
    assert.equal(
      availablePaymentProviders().includes("demo"),
      false,
      "demo was offered as a payment provider in production",
    );
  });
});
