import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

/**
 * Signing in should return you to the page you were on.
 *
 * Six links did not: the two in the navbar, both chat entry points, and the
 * one on /rewards. A person reading a conversation signed in and lost the
 * thread; somebody looking at their credit landed on the home page. Five other
 * links did it correctly, which is the worst arrangement -- the behaviour
 * looks deliberate from either side.
 *
 * Two are deliberately exempt and named here rather than left to be rediscovered.
 */
const EXEMPT = new Map([
  // A role picker. After signing in you want your portal, not the picker again.
  ["app/join/page.tsx", "role picker: the default destination is the portal"],
  // The sign-in page's own links would loop.
  ["app/auth/sign-in/page.tsx", "returning here would loop"],
]);

const files = execFileSync("git", ["ls-files", "app/**/*.tsx", "components/**/*.tsx"], { encoding: "utf8" })
  .split("\n").filter(Boolean);

test("every sign-in link carries a return path", () => {
  const offenders: string[] = [];
  for (const file of files) {
    if (EXEMPT.has(file)) continue;
    const src = readFileSync(file, "utf8");
    for (const [, link] of src.matchAll(/href="(\/auth\/sign-in[^"]*)"/g)) {
      // A template or variable href is resolved at runtime; only literals are
      // checkable here, and a literal without `next` loses the person's place.
      if (!link.includes("next=")) offenders.push(`${file}: ${link}`);
    }
  }
  assert.deepEqual(offenders, [],
    `these sign-in links do not come back:\n  ${offenders.join("\n  ")}\n`
      + "add ?next=<encoded path>, or add the file to EXEMPT with the reason");
});

test("the navbar builds its return path from the current page", () => {
  // The navbar cannot use a literal: it appears on every page, so its return
  // path has to be the page it is on. This asserts it still is.
  const navbar = readFileSync("components/site/navbar.tsx", "utf8");
  assert.match(navbar, /signInHref/, "navbar no longer computes a sign-in href");
  assert.match(navbar, /encodeURIComponent\(pathname\)/, "navbar does not encode the current path");
  assert.match(navbar, /startsWith\("\/auth\//, "navbar would send /auth pages back to themselves");
});
