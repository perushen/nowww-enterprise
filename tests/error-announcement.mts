import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * An error a screen reader is never told about.
 *
 * A conditionally rendered error message appears silently: the page does not
 * move, focus does not change, and nothing is announced. Somebody using a screen
 * reader is left on a step that will not advance with no idea why — which is the
 * same failure the three onboarding flows had, where a wrong phone number
 * produced a message they could not perceive.
 *
 * `role="alert"` makes the region live, so the text is read when it appears.
 * This is the tripwire for the class.
 */

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...tsxFiles(path));
    else if (entry.endsWith(".tsx")) out.push(path);
  }
  return out;
}

const files = [
  ...tsxFiles(new URL("../app", import.meta.url).pathname),
  ...tsxFiles(new URL("../components", import.meta.url).pathname),
];

/** `{error && ...}`, `{problem && ...}` — a message rendered only on failure. */
const CONDITIONAL_ERROR = /\{\s*(error|problem|err)\w*\s*&&/;

test("every conditionally rendered error is announced", () => {
  const silent: string[] = [];
  for (const file of files) {
    const lines = readFileSync(file, "utf8").split("\n");
    for (const [index, line] of lines.entries()) {
      if (!CONDITIONAL_ERROR.test(line)) continue;
      // The element may open on this line or the next; three lines covers both.
      const window = lines.slice(index, index + 3).join("\n");
      // A region that names itself is already reachable; it simply is not an
      // alert. components/explore/explore-home.tsx renders a `problem` that is a
      // category of need rather than a failure, inside a labelled section, and
      // making it an alert would interrupt a screen reader for ordinary content.
      const deliberatelyLabelled = /aria-labelledby=|aria-label=/.test(window);
      if (!window.includes('role="alert"') && !window.includes("aria-live") && !deliberatelyLabelled) {
        silent.push(`${file.replace(/.*\/(app|components)\//, "$1/")}:${index + 1}`);
      }
    }
  }
  assert.deepEqual(
    silent,
    [],
    `these errors appear without being announced:\n  ${silent.join("\n  ")}`,
  );
});

test("the tripwire would catch a silent error", () => {
  // Guarding the guard.
  const silent = `{error && <p className="text-sm text-danger">{error}</p>}`;
  assert.equal(CONDITIONAL_ERROR.test(silent), true);
  assert.equal(silent.includes('role="alert"'), false);

  const announced = `{error && <p className="text-sm text-danger" role="alert">{error}</p>}`;
  assert.equal(announced.includes('role="alert"'), true);
});

test("the sweep is not vacuous", () => {
  const withErrors = files.filter((f) =>
    readFileSync(f, "utf8").split("\n").some((l) => CONDITIONAL_ERROR.test(l)),
  );
  assert.ok(withErrors.length >= 15, `only ${withErrors.length} files render a conditional error; the pattern has drifted`);
});
