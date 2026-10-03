import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

/**
 * A pilot proposal merchant is named one way everywhere a customer can see it.
 *
 * It was called "Pilot preview", "Preview only", "Proposal storefront",
 * "listed as a proposal" and "Proposal storefront for 6 month pilot" on
 * different screens, so nobody could tell whether those were the same thing.
 * The words live in lib/pilot-proposal.ts; this keeps the old ones out of
 * every customer-facing file and the app's copy equal to the original.
 */

const ROOT = new URL("..", import.meta.url).pathname;

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(join(ROOT, path)).isDirectory() ? files(path) : /\.(tsx?|mts)$/.test(name) ? [path] : [];
  });
}

const RETIRED = [
  /pilot previews?/i,
  /preview only/i,
  /view preview/i,
  /proposal storefront/i,
  /listed as a (proposal|preview)/i,
  /6 month pilot/i,
  /is a preview/i,
  /not on NOWWW yet/i,
];

/** Only text a customer reads: string and JSX content, not comments. */
function visibleText(source: string) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}

test("no customer-facing file uses a retired name for a pilot proposal", () => {
  const scanned = [...files("app"), ...files("components"), ...files("lib"), ...files("mobile/app"), ...files("mobile/src")];
  assert.ok(scanned.length > 100, "the scan found almost nothing; the paths have moved");
  const offenders: string[] = [];
  for (const path of scanned) {
    const text = visibleText(readFileSync(join(ROOT, path), "utf8"));
    for (const pattern of RETIRED) if (pattern.test(text)) offenders.push(`${path}: ${pattern}`);
  }
  assert.deepEqual(offenders, []);
});

test("the app's copy of the wording is the website's, byte for byte", () => {
  // The app cannot import from outside mobile/, so it keeps a copy. Edit
  // lib/pilot-proposal.ts and copy it across.
  assert.equal(
    readFileSync(join(ROOT, "mobile/src/pilot-proposal.ts"), "utf8"),
    readFileSync(join(ROOT, "lib/pilot-proposal.ts"), "utf8"),
  );
});

test("the wording says what a pilot proposal means for the customer", async () => {
  const { PILOT_PROPOSAL, PILOT_PROPOSAL_TAG, pilotProposalNote } = await import("../lib/pilot-proposal");
  assert.equal(PILOT_PROPOSAL, "Pilot proposal");
  assert.match(PILOT_PROPOSAL_TAG, /^Pilot proposal · ordering unavailable$/);
  assert.match(pilotProposalNote("Food Lover's Market"), /^Food Lover's Market is a pilot proposal: its prices are indicative and it can't take orders/);
});
