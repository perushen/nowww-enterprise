import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * WCAG contrast, computed from the tokens rather than eyeballed.
 *
 * 1.4.3 wants 4.5:1 for body text. 1.4.11 wants 3:1 for the visual information
 * that identifies a user interface component — which includes the border of a
 * text input, and is the one that was failing: `.input-field` draws its border
 * with --border-strong, at 1.83:1 in light and 2.75:1 in dark. Every text field
 * on the platform had an edge you could barely see, which §12 of the product
 * directive cares about specifically, for people who are not comfortable with
 * technology and for anyone on a phone in daylight.
 */
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function tokens(re: RegExp): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of css.matchAll(re)) {
    for (const [, name, value] of m[1].matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})/g)) out[name] = value;
  }
  return out;
}
const light = tokens(/(?:^|\n):root\s*\{([\s\S]*?)\n\}/g);
const dark = { ...light, ...tokens(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\}/g) };

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text that a person reads, against the surface it is painted on. */
const TEXT = [["--text", "--bg"], ["--text", "--surface"], ["--text-muted", "--bg"],
  ["--text-muted", "--surface"], ["--accent", "--bg"], ["--accent", "--surface"],
  ["--danger", "--bg"], ["--danger", "--surface"], ["--warning", "--bg"],
  ["--warning", "--surface"], ["--on-primary", "--accent"]];

/** Non-text that identifies a control: the input border, both themes. */
const CONTROL = [["--border-strong", "--surface"], ["--border-strong", "--bg"]];

for (const [name, set] of [["light", light], ["dark", dark]] as const) {
  test(`${name}: text meets WCAG AA (4.5:1)`, () => {
    const failing = TEXT
      .filter(([fg, bg]) => set[fg] && set[bg] && contrast(set[fg], set[bg]) < 4.5)
      .map(([fg, bg]) => `${fg} on ${bg}: ${contrast(set[fg], set[bg]).toFixed(2)}`);
    assert.deepEqual(failing, [], `below 4.5:1 in ${name}:\n  ${failing.join("\n  ")}`);
  });

  test(`${name}: an input border is visible (3:1, WCAG 1.4.11)`, () => {
    const failing = CONTROL
      .filter(([fg, bg]) => set[fg] && set[bg] && contrast(set[fg], set[bg]) < 3)
      .map(([fg, bg]) => `${fg} on ${bg}: ${contrast(set[fg], set[bg]).toFixed(2)}`);
    assert.deepEqual(failing, [], `below 3:1 in ${name}:\n  ${failing.join("\n  ")}`);
  });
}

test(".input-field still draws its border with the token this checks", () => {
  // If the border moves to another token, the numbers above stop describing
  // anything a user sees.
  const rule = css.match(/\.input-field\{[^}]*\}/)?.[0] ?? "";
  assert.match(rule, /border:\s*1px solid var\(--border-strong\)/,
    ".input-field no longer uses --border-strong; point this test at whatever it uses now");
});
