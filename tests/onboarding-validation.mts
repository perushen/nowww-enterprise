import assert from "node:assert/strict";
import test from "node:test";

/**
 * What sign-up checks before letting somebody move on.
 *
 * The rule that matters here is agreement with the server. A client check that
 * disagrees is worse than none: it either blocks a number the server would have
 * taken, or promises one it will refuse at the last button.
 */
const {
  normaliseSouthAfricanPhone, emailProblem, nameProblem, phoneProblem, passwordProblem,
} = await import("../lib/onboarding-validation");
const { validSouthAfricanPhone } = await import("../lib/auth/profile-validation");

test("the way South Africans actually write a number is accepted", () => {
  // Nobody types +27821234567. Refusing these and calling it validation is how
  // a sign-up is lost.
  for (const written of [
    "0821234567", "082 123 4567", "082-123-4567", "(082) 123 4567",
    "+27821234567", "+27 82 123 4567", "27821234567", "0027821234567",
    "  082 123 4567  ",
  ]) {
    assert.equal(normaliseSouthAfricanPhone(written), "+27821234567", written);
  }
});

test("a landline normalises the same way", () => {
  assert.equal(normaliseSouthAfricanPhone("031 555 1234"), "+27315551234");
  assert.equal(normaliseSouthAfricanPhone("021 000 0000"), "+27210000000");
});

test("everything the normaliser returns is something the server accepts", () => {
  // The agreement this whole file exists for.
  for (const written of ["0821234567", "082 123 4567", "+27 31 555 1234", "27735559876"]) {
    const normalised = normaliseSouthAfricanPhone(written);
    assert.ok(normalised, written);
    assert.ok(validSouthAfricanPhone(normalised), `server refused ${normalised} from ${written}`);
  }
});

test("what is not a South African number is refused, not guessed at", () => {
  for (const bad of [
    "", "   ", "12345", "082123456", "08212345678", "+441234567890",
    "+27021234567", "0021234567", "not a phone", "++27821234567",
  ]) {
    assert.equal(normaliseSouthAfricanPhone(bad), null, JSON.stringify(bad));
  }
  assert.equal(normaliseSouthAfricanPhone(null), null);
  assert.equal(normaliseSouthAfricanPhone(undefined), null);
  assert.equal(normaliseSouthAfricanPhone(27821234567), null, "a number is not a string");
});

test("a toll-free 080 number is accepted, because the server accepts it", () => {
  // Not a mobile, and a real South African prefix. Refusing it here would be the
  // divergence this file exists to prevent: the server would have taken it.
  assert.equal(normaliseSouthAfricanPhone("0800 000 000"), "+27800000000");
  assert.ok(validSouthAfricanPhone("+27800000000"));
});

test("a leading zero after the country code is not a valid subscriber number", () => {
  // +270... would pass a loose \d{9} check and is not a real number.
  assert.equal(normaliseSouthAfricanPhone("+270821234567"), null);
  assert.equal(normaliseSouthAfricanPhone("00821234567"), null);
});

test("the phone message tells somebody what to type", () => {
  assert.match(String(phoneProblem("")), /Enter your phone number/);
  // Shows the format rather than only naming the rule.
  assert.match(String(phoneProblem("12345")), /082 123 4567/);
  assert.equal(phoneProblem("082 123 4567"), null);
});

test("the email rule matches the server's", () => {
  assert.match(String(emailProblem("")), /Enter your email/);
  for (const bad of ["nope", "a@b", "a b@c.co", "@nowww.co.za", "a@@b.co"]) {
    assert.ok(emailProblem(bad), bad);
  }
  for (const good of ["a@b.co", "shop.owner+tag@nowww.co.za"]) {
    assert.equal(emailProblem(good), null, good);
  }
});

test("a one-letter name is refused here rather than by the server at the end", () => {
  assert.ok(nameProblem("A"));
  assert.ok(nameProblem(" "));
  assert.equal(nameProblem("Bo"), null);
});

test("a password is only demanded when one is actually needed", () => {
  // Signed in already, or no auth service: nothing to choose.
  assert.equal(passwordProblem("", false), null);
  assert.ok(passwordProblem("short", false), "a short one is still refused if given");
  assert.ok(passwordProblem("", true));
  assert.ok(passwordProblem("1234567", true));
  assert.equal(passwordProblem("12345678", true), null);
});
