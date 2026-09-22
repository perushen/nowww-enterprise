import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Dark is declared twice: once for `[data-theme="dark"]`, which the pre-paint
 * script in app/layout.tsx sets, and once behind `prefers-color-scheme` for
 * when that script did not run — JavaScript off, or the inline script blocked.
 *
 * Two declarations of one palette drift. Both had, in different ways:
 *
 *   - the colour set was six tokens short, so --danger and --warning kept
 *     light-mode values that fail contrast on a dark surface;
 *   - the sculpted-material set had NO prefers-color-scheme branch at all,
 *     so --reflection stayed at 48% white and .glass-nav and every
 *     .card-surface painted it as a gradient: a white wash across the
 *     navigation and every card, taking the text under it with them.
 *
 * The second is why this compares every `:root[data-theme="dark"]` block
 * against every system-dark block rather than the first of each. Checking one
 * pair is what let the materials set through.
 */
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function tokensIn(blocks: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const body of blocks) {
    for (const [, name, value] of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)/g)) {
      out.set(name, value.trim());
    }
  }
  return out;
}

const bodies = (re: RegExp) => [...css.matchAll(re)].map((m) => m[1]);

const explicitBlocks = bodies(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/g);
const systemBlocks = bodies(/:root:not\(\[data-theme\]\)\s*\{([^}]*)\}/g);
const lightBlocks = bodies(/(?:^|\n):root\s*\{([^}]*)\}/g);

test("every dark declaration has a system-dark counterpart", () => {
  assert.ok(explicitBlocks.length > 0, "no [data-theme=dark] blocks found");
  assert.equal(
    systemBlocks.length, explicitBlocks.length,
    `${explicitBlocks.length} [data-theme="dark"] blocks but ${systemBlocks.length} system-dark blocks — `
      + "a dark token set with no prefers-color-scheme branch renders light for anyone without the script",
  );
});

test("both dark paths set the same tokens", () => {
  const explicit = tokensIn(explicitBlocks);
  const system = tokensIn(systemBlocks);
  const onlyExplicit = [...explicit.keys()].filter((k) => !system.has(k));
  const onlySystem = [...system.keys()].filter((k) => !explicit.has(k));
  assert.deepEqual(onlyExplicit, [], `missing from the prefers-color-scheme branch: ${onlyExplicit}`);
  assert.deepEqual(onlySystem, [], `missing from [data-theme="dark"]: ${onlySystem}`);
});

test("both dark paths agree on every value", () => {
  // Same names, different values is the subtler drift: two blocks that look
  // alike and are not.
  const explicit = tokensIn(explicitBlocks);
  const system = tokensIn(systemBlocks);
  const differing = [...explicit.entries()]
    .filter(([k, v]) => system.get(k) !== v)
    .map(([k, v]) => `${k}: ${v} vs ${system.get(k)}`);
  assert.deepEqual(differing, [], `dark values disagree:\n  ${differing.join("\n  ")}`);
});

test("no dark token silently keeps its light value", () => {
  const explicit = tokensIn(explicitBlocks);
  const light = tokensIn(lightBlocks);
  for (const [name, lightValue] of light) {
    if (!explicit.has(name)) continue;
    if (name.startsWith("--radius") || name.startsWith("--container") || name === "--ease-out") continue;
    assert.notEqual(
      explicit.get(name), lightValue,
      `${name} is identical in light and dark; if deliberate, declare it once outside the dark block`,
    );
  }
});

test("the static theme-color matches the light page background", () => {
  // Static metadata cannot read a custom property, so this one value is
  // repeated in app/layout.tsx. It was #f4f6f2 against a --bg of #f6f7f9 --
  // the browser chrome a different colour from the page it framed. Barely
  // visible, and the kind of duplication that widens the next time --bg moves.
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const declared = layout.match(/themeColor:\s*"(#[0-9a-fA-F]{6})"/)?.[1]?.toLowerCase();
  assert.ok(declared, "no themeColor found in app/layout.tsx metadata");
  const lightBg = tokensIn(lightBlocks).get("--bg")?.toLowerCase();
  assert.equal(declared, lightBg, `themeColor ${declared} does not match the light --bg ${lightBg}`);
});
