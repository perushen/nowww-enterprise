import assert from "node:assert/strict";
import test from "node:test";
import { configHazards, validateEnv } from "../lib/env";

const name = "NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED";
function withFlag(value: string | undefined, check: () => void) {
  const previous = process.env[name];
  try {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
    check();
  } finally {
    if (previous === undefined) delete process.env[name]; else process.env[name] = previous;
  }
}

test("environment preflight accepts only the documented staged merchant-policy flag values", () => {
  for (const value of [undefined, "", "false", "true"]) withFlag(value, () => {
    assert.equal(configHazards().some(message => message.includes(name)), false);
  });
});

test("malformed merchant admission flags fail preflight rather than silently disabling policy enforcement", () => {
  for (const value of ["TRUE", "False", "1", " true ", "disabled"]) withFlag(value, () => {
    assert.equal(configHazards().some(message => message.includes(name)), true);
    assert.equal(validateEnv().ok, false);
    assert.throws(() => validateEnv(true));
  });
});
