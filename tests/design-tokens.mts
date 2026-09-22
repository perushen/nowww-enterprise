import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";

/**
 * Design tokens that nothing uses, which is how a design system quietly becomes
 * three design systems.
 *
 * WHAT THIS REPLACES. `app/globals.css` defined sixty-seven custom properties
 * across three naming families: the raw palette (`--bg`, `--accent`, `--text`),
 * the Tailwind theme (`--color-bg`, `--color-primary`), and a third set of pure
 * aliases — `--primary: var(--accent)`, `--foreground: var(--text)` — that
 * nothing referenced at all. A designer who changed `--primary` changed nothing
 * on screen, because every component reaches the same colour through
 * `--color-primary` or `--accent`. That is the expensive kind of design-system
 * defect: the names do not mean what they appear to mean, and the only way to
 * find out is to change one and watch nothing happen.
 *
 * Eleven were deleted. All eight before/after screenshots — two routes, two
 * widths, both themes — were byte-identical, which is what a refactor should
 * look like.
 *
 * WHY A TEST RATHER THAN A TIDY-UP. The aliases were not written carelessly;
 * they were almost certainly a compatibility shim during a migration that then
 * completed. Without something that fails, the next migration leaves its own
 * shim behind and the drift is back within a release.
 *
 * `@theme inline` is deliberately exempt. Tokens declared there exist to
 * generate Tailwind utility classes — `--color-surface` is what makes
 * `bg-surface` work — so they are consumed by class names rather than by
 * `var()`, and a `var()` search cannot see it.
 */

const SOURCE_DIRS = ["../app", "../components", "../lib"] as const;

/**
 * Injected at runtime by `next/font` on the html element, so they are
 * referenced in CSS and defined nowhere in it. Not drift.
 */
const INJECTED_AT_RUNTIME = new Set(["--font-outfit", "--font-geist-mono"]);

const cssPath = new URL("../app/globals.css", import.meta.url).pathname;
const css = readFileSync(cssPath, "utf8");

/**
 * Every `@theme inline { ... }` block, which together own the Tailwind utility
 * namespace.
 *
 * Deliberately all of them, not the first. There is a second one-line block
 * further down declaring `--color-border`, and an earlier version of this test
 * that only found the first reported it as dead. `border-border` is used in
 * three components, so acting on that would have broken them — which is the
 * argument for checking a finding before deleting what it points at.
 */
function themeBlocks(): string {
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const start = css.indexOf("@theme inline", from);
    if (start === -1) break;
    const open = css.indexOf("{", start);
    let depth = 0;
    for (let i = open; i < css.length; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}" && --depth === 0) {
        out.push(css.slice(open, i));
        from = i;
        break;
      }
    }
    if (from <= start) break;
  }
  return out.join("\n");
}

const theme = themeBlocks();
const outsideTheme = theme
  ? theme.split("\n").reduce((rest, block) => rest.replace(block, ""), css)
  : css;

function definitionsIn(source: string) {
  return new Set([...source.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if ([".ts", ".tsx", ".css", ".js"].includes(extname(entry))) out.push(path);
  }
  return out;
}

const allSource = [
  css,
  ...SOURCE_DIRS.flatMap((dir) => sourceFiles(new URL(dir, import.meta.url).pathname))
    .map((file) => readFileSync(file, "utf8")),
].join("\n");

const referenced = new Set(
  [...allSource.matchAll(/var\(\s*(--[a-z0-9-]+)/g)].map((m) => m[1]),
);

test("every design token is referenced by something", () => {
  const defined = definitionsIn(outsideTheme);
  const themeOwned = definitionsIn(theme);

  const orphans = [...defined]
    .filter((token) => !themeOwned.has(token) && !referenced.has(token))
    .sort();

  assert.deepEqual(
    orphans,
    [],
    `These tokens are defined and referenced nowhere: ${orphans.join(", ")}. ` +
      "A token nothing reads is a name that lies — change it and nothing moves. " +
      "Delete it, or wire it to the thing it claims to control.",
  );
});

test("every token a stylesheet reads is defined somewhere", () => {
  const defined = new Set([...definitionsIn(css)]);

  const undefinedTokens = [...referenced]
    .filter((token) => !defined.has(token) && !INJECTED_AT_RUNTIME.has(token))
    .sort();

  assert.deepEqual(
    undefinedTokens,
    [],
    `These tokens are read but never defined: ${undefinedTokens.join(", ")}. ` +
      "A var() with no definition falls back silently, so this shows up as a " +
      "slightly wrong colour rather than as an error.",
  );
});

test("the Tailwind theme resolves to the palette, not to literal values", () => {
  assert.ok(theme, "@theme inline block not found — update or delete this test");

  // Every --color-* in the theme should point at a palette token, so that light
  // and dark are swapped in one place. A literal here is a colour that cannot
  // change with the theme.
  const literals = [...theme.matchAll(/(--color-[a-z0-9-]+)\s*:\s*([^;]+)/g)]
    .filter(([, , value]) => !value.trim().startsWith("var("))
    .map(([, name]) => name);

  assert.deepEqual(
    literals,
    [],
    `These theme colours are literals rather than palette references: ${literals.join(", ")}. ` +
      "They will not change between light and dark.",
  );
});
