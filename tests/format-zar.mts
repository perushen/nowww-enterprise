import assert from "node:assert/strict";
import test from "node:test";
import { formatZar } from "../lib/utils";

// The browser's own en-ZA output, which the server must match exactly so a
// server-rendered amount neither shows a decimal comma nor fails hydration.
test("rands print the same on the server as in the browser", () => {
  assert.equal(formatZar(32), "R 32.00");
  assert.equal(formatZar(160), "R 160.00");
  assert.equal(formatZar(2650000), "R 2,650,000.00");
  assert.equal(formatZar(0.5), "R 0.50");
  assert.equal(formatZar(1234.567), "R 1,234.57");
  assert.equal(formatZar(-5), "-R 5.00");
  assert.equal(formatZar(0), "R 0.00");
});

test("a value that is not a number never prints NaN", () => {
  assert.ok(!formatZar(Number.NaN).includes("NaN"));
});
