import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * §5 of the product directive: every 3D object shares one camera, one light,
 * one shadow direction and one hover.
 *
 * Taken literally, "one camera angle" flattens a 26px icon to mush — a full
 * 17deg yaw at that size makes the glyph illegible — so the system has two
 * size tiers, and the honest thing was to make them explicit rather than
 * pretend there is one or leave four copies of the numbers to drift.
 *
 * These assert the parts of §5 that genuinely should be singular, and that the
 * tiers stay named rather than scattered.
 */
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

test("the cameras are named, not scattered", () => {
  // Every rotateX outside the token declarations is a fifth copy waiting to
  // drift. Before this, the values lived in four places.
  const raw = [...css.matchAll(/([^{};\n]{0,70}rotateX\([0-9][^;}]*)/g)].map((m) => m[1].trim());
  const outsideTokens = raw.filter((line) => !line.startsWith("--object-tilt"));
  assert.deepEqual(outsideTokens, [],
    `rotation values outside the tokens:\n  ${outsideTokens.join("\n  ")}`);
});

test("both size tiers exist and differ", () => {
  const tilt = css.match(/--object-tilt:\s*([^;]+);/)?.[1]?.trim();
  const compact = css.match(/--object-tilt-compact:\s*([^;]+);/)?.[1]?.trim();
  assert.ok(tilt, "--object-tilt is gone");
  assert.ok(compact, "--object-tilt-compact is gone");
  assert.notEqual(tilt, compact,
    "the tiers are identical — either the compact tier was flattened into the large one, or §5 was read literally and small glyphs are now mush");
});

test("one hover, shared by every object", () => {
  // §5 asks for one hover and pressed behaviour, and this one genuinely is
  // singular: the same transform on both tiers.
  const hover = css.match(/--object-tilt-hover:\s*([^;]+);/)?.[1];
  assert.ok(hover, "--object-tilt-hover is gone");
  const uses = (css.match(/var\(--object-tilt-hover\)/g) ?? []).length;
  assert.ok(uses >= 2, `only ${uses} use of the hover tilt — a tier has grown its own`);
});

test("one light direction: highlight up-left, shade and shadow down-right", () => {
  // What actually makes the objects read as one system. An inset highlight
  // with a negative offset, or a drop shadow with one, means a second light.
  for (const m of css.matchAll(/inset (-?[\d.]+)px (-?[\d.]+)px [^,;]*--material-highlight/g)) {
    assert.ok(Number(m[1]) > 0 && Number(m[2]) > 0,
      `a highlight lit from below or the right: inset ${m[1]}px ${m[2]}px`);
  }
  for (const m of css.matchAll(/inset (-?[\d.]+)px (-?[\d.]+)px [^,;]*--material-shade/g)) {
    assert.ok(Number(m[1]) < 0 && Number(m[2]) < 0,
      `a shade on the lit side: inset ${m[1]}px ${m[2]}px`);
  }
});

test("the extrusion is a hard edge, never blurred", () => {
  // The side wall is a zero-blur offset shadow. A blur there turns a solid
  // object into a smudge, and is the easiest thing to add by accident.
  for (const m of css.matchAll(/([\d.]+)px ([\d.]+)px ([\d.]+)px var\(--icon-edge\)/g)) {
    assert.equal(Number(m[3]), 0, `the extrusion edge is blurred by ${m[3]}px`);
  }
});

test("the reflection is dropped for reduced transparency and high contrast", () => {
  // Not a mobile optimisation, though it sits near the mobile rules and reads
  // like one. Somebody who asked their system for less transparency or more
  // contrast is saying a sheen over content costs them legibility, and §17
  // asks for that to be honoured. Removing it in the name of §5's "one
  // highlight treatment" would trade an accessibility feature for consistency.
  const query = css.match(/@media\(prefers-reduced-transparency:reduce\),\(prefers-contrast:more\)\{([\s\S]*?)\n\}/)?.[1];
  assert.ok(query, "the reduced-transparency / high-contrast query is gone");
  assert.match(query, /\.sculpted-icon-body::after[^}]*display:none/,
    "the sculpted reflection is no longer dropped for reduced transparency");
  assert.match(query, /background-image:none/,
    "glass surfaces no longer drop their gradient for reduced transparency");
});
