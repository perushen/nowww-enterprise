import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

/**
 * Every pressable thing in the app says it is a button. Without the role a
 * screen reader reads "Confirm pickup" as plain text, and the General's whole
 * job flow (confirm pickup, arrived, complete handover, release) was like
 * that. Found driving the app by its accessibility tree.
 */
const dirs = ["../mobile/app/", "../mobile/src/"];

function openingTags(source: string) {
  const tags: Array<{ line: number; tag: string }> = [];
  for (const m of source.matchAll(/<Pressable\b/g)) {
    let i = m.index! + m[0].length;
    let depth = 0;
    for (; i < source.length; i++) {
      const ch = source[i];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth === 0 && source[i - 1] !== "=") break;
    }
    tags.push({ line: source.slice(0, m.index).split("\n").length, tag: source.slice(m.index, i + 1) });
  }
  return tags;
}

test("every Pressable in the app has an accessibility role", () => {
  const missing: string[] = [];
  let seen = 0;
  for (const dir of dirs) {
    const url = new URL(dir, import.meta.url);
    for (const file of readdirSync(url).filter((f) => f.endsWith(".tsx"))) {
      for (const { line, tag } of openingTags(readFileSync(new URL(file, url), "utf8"))) {
        seen++;
        if (!/accessibilityRole=|\brole=/.test(tag)) missing.push(`${dir}${file}:${line}`);
      }
    }
  }
  assert.ok(seen > 50, `expected to find the app's buttons, found ${seen}`);
  assert.deepEqual(missing, [], "these have no role, so a screen reader does not call them buttons");
});
