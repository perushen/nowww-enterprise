import assert from "node:assert/strict";
import test from "node:test";
import { validSouthAfricanPhone } from "../lib/auth/profile-validation";
import { tidySouthAfricanPhone } from "../mobile/src/phone";

/**
 * The mobile app's phone handling, checked against the server's own rule.
 *
 * The web flows deliberately carry no `+27` regex of their own, because a
 * client rule that disagrees with the server either blocks a number it would
 * have taken or promises one it will refuse. Mobile cannot import the server's
 * validator at runtime -- different bundle, different process -- so it tidies
 * instead of judging, and this test is what keeps the tidying honest.
 *
 * It runs in the web suite on purpose: this is the only place both halves can
 * be loaded at once, so it is the only place the drift can be seen.
 */

const TYPED = [
  "0821234567", "082 123 4567", "082-123-4567", "(082) 123 4567",
  "+27821234567", "+27 82 123 4567", "27821234567", "0027821234567",
  // 080 and 071 are real South African prefixes. A client rule invented from
  // memory tends to refuse the first of these, which is how the web flow's
  // own test once asserted the wrong thing.
  "0800000000", "0711234567", "0621234567",
];

test("every shape a person types becomes one the server accepts", () => {
  for (const input of TYPED) {
    const tidied = tidySouthAfricanPhone(input);
    assert.equal(
      validSouthAfricanPhone(tidied), true,
      `"${input}" became "${tidied}", which the server refuses — the app would promise an account it cannot create`,
    );
  }
});

test("tidying is idempotent, so a re-render cannot corrupt what was typed", () => {
  for (const input of TYPED) {
    const once = tidySouthAfricanPhone(input);
    assert.equal(tidySouthAfricanPhone(once), once, input);
  }
});

test("it does not invent a valid number out of something that is not one", () => {
  // Tidying must not rescue a number; the server decides, and it has to be
  // given something honest to decide about.
  for (const nonsense of ["", "12345", "not a number", "08212345"]) {
    const tidied = tidySouthAfricanPhone(nonsense);
    assert.equal(
      validSouthAfricanPhone(tidied), false,
      `"${nonsense}" was tidied into "${tidied}", which the server would accept`,
    );
  }
});
