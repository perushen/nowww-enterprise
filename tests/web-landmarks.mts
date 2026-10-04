import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/**
 * "Skip to content" has somewhere to go, and no page is a dead end.
 *
 * The root layout's first focusable element is a skip link to `#main-content`.
 * The pre-launch sweep found pages with no such target — the link did nothing —
 * and two pages with no navigation at all: /support in every state, and
 * /rewards while loading, signed out or failed (a lone card on a blank screen,
 * reached from the bottom nav and from the error page's "Contact support").
 * Signed out, /rewards also had no heading and its "Sign in" forgot where the
 * person was going.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const TARGETS = [
  "../app/chat/page.tsx",
  "../app/rewards/page.tsx",
  "../app/support/page.tsx",
  "../app/tech-brief/page.tsx",
  "../app/not-found.tsx",
  "../app/error.tsx",
];

test("each page gives the skip link a <main id=\"main-content\"> to land on", () => {
  const missing = TARGETS.filter((path) => !/<main id="main-content"/.test(read(path)));
  assert.deepEqual(missing, [], `no #main-content landmark in:\n  ${missing.join("\n  ")}`);
});

/** Every `<main id="main-content"` sits directly inside an `<AppShell>`. */
function framesInShell(source: string) {
  const mains = [...source.matchAll(/<main id="main-content"/g)];
  const unframed = mains.filter((m) => !/<AppShell>\s*$/.test(source.slice(Math.max(0, m.index! - 40), m.index)));
  return { count: mains.length, unframed: unframed.length };
}

test("support keeps the site navigation while loading, signed out and signed in", () => {
  const { count, unframed } = framesInShell(read("../app/support/page.tsx"));
  assert.equal(count, 3, "loading, signed out and signed in each render a main");
  assert.equal(unframed, 0);
});

test("rewards keeps the site navigation while loading, signed out, failed and signed in", () => {
  const source = read("../app/rewards/page.tsx");
  const { count, unframed } = framesInShell(source);
  assert.equal(count, 4, "loading, signed out, failed and signed in each render a main");
  assert.equal(unframed, 0);
  assert.match(source, /<h1[^>]*>Rewards<\/h1>\s*<p className="text-sm text-muted">Sign in to see your rewards\.<\/p>/);
  assert.match(source, /href="\/auth\/sign-in\?next=%2Frewards"/);
});
