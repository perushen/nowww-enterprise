import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * §12 of the product directive asks for large touch targets. Measured in a
 * browser at 360 and 430 wide, several controls were under 44px — and the
 * mobile media query was the thing making them small:
 *
 *   .menu-toggle{display:flex;width:35px}
 *   .location-button{...;min-height:32px}
 *
 * The menu toggle is the primary navigation control on every page, narrowed to
 * 35px in the one place it is pressed with a thumb rather than clicked. A few
 * declarations later in the same query, .mobile-dock a already used 48px, so
 * this was inconsistency rather than a decision.
 *
 * These read the stylesheet rather than a browser so they run in the ordinary
 * suite; `npm run smoke:web` covers the rendered side.
 */
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

/** Controls pressed with a thumb, and the smallest they may be. */
const CONTROLS = [
  ".menu-toggle", ".send-button", ".conversation-new",
  ".location-button", ".location-chip", ".preferences-button", ".icon-button",
];

/** Every declared width/height/min-height for a selector, anywhere in the file. */
function sizes(selector: string): number[] {
  const out: number[] = [];
  const escaped = selector.replace(".", "\\.");
  for (const m of css.matchAll(new RegExp(`${escaped}\\{([^}]*)\\}`, "g"))) {
    for (const [, px] of m[1].matchAll(/(?:^|;)\s*(?:min-)?(?:width|height)\s*:\s*(\d+)px/g)) {
      out.push(Number(px));
    }
  }
  return out;
}

for (const selector of CONTROLS) {
  test(`${selector} is never sized below 44px`, () => {
    const small = sizes(selector).filter((n) => n < 44);
    assert.deepEqual(small, [],
      `${selector} declares ${small.join(", ")}px somewhere — a thumb needs 44`);
  });
}

test("the mobile query does not shrink what it should be enlarging", () => {
  // The exact shape of the original defect: a max-width query narrowing a
  // control. Catching the pattern is worth more than catching the two values.
  const mobile = css.match(/@media\(max-width:767px\)\{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.ok(mobile, "the mobile media query moved; point this test at it");
  const offenders: string[] = [];
  for (const [, sel, px] of mobile.matchAll(/(\.[a-z-]+)\{[^}]*?(?:min-)?(?:width|height):\s*(\d+)px/g)) {
    if (CONTROLS.includes(sel) && Number(px) < 44) offenders.push(`${sel}: ${px}px`);
  }
  assert.deepEqual(offenders, [], `shrunk on mobile: ${offenders.join(", ")}`);
});
