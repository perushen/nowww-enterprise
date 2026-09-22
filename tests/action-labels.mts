import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import ts from "typescript";

/**
 * §12 and §14 of the product directive: every important action says what will
 * happen, and vague buttons like "Continue" are replaced with precise ones.
 *
 * A manual audit said the codebase was already there -- dozens of precise
 * labels ("Continue to secure payment", "Sign in to view orders", "I have
 * collected my order") against one bare "Save" on the location sheet. A first
 * pass at this test, a regex for ">Continue<", found three more the audit had
 * missed: the button in all three onboarding flows, where the label sat on its
 * own JSX line so the eye slid past it.
 *
 * That regex then turned out to be useless as a guard. Putting a comment above
 * the label -- which the fix itself did -- moved something between the ">" and
 * the word, and the pattern went blind. It passed with the bare label restored.
 * So the check reads the JSX for real: it asks the TypeScript parser for each
 * control's static text, which no amount of comments, attributes or sibling
 * icons can hide.
 */
const files = execFileSync("git", ["ls-files", "app", "components"],
  { encoding: "utf8" }).split("\n").filter(f => f.endsWith(".tsx"));

/** A label that tells the reader nothing about what pressing it does. */
const BARE = new Set(["continue", "submit", "ok", "okay", "next", "go", "done",
  "save", "proceed", "apply", "update", "send", "start", "confirm", "yes", "no"]);

type Label = { text: string; dynamic: boolean };

/** The words a reader actually sees on a control, and whether any are computed. */
function labelOf(node: ts.JsxElement | ts.JsxSelfClosingElement): Label {
  const parts: string[] = [];
  let dynamic = false;
  const walk = (n: ts.Node) => {
    if (ts.isJsxText(n)) {
      const text = n.text.trim();
      if (text) parts.push(text);
      return;
    }
    if (ts.isJsxExpression(n)) {
      // A comment-only brace, {/* like this */}, leaves expression undefined,
      // so it contributes nothing -- which is the whole point of the rewrite.
      const e = n.expression;
      // {"..."} and {`...`} are literal text a reader sees.
      if (e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))) {
        const text = e.text.trim();
        if (text) parts.push(text);
      } else if (e) {
        // Anything computed -- {STEPS[step + 1]}, {busy ? ... : ...} -- means
        // the label says more than the bare word we are hunting.
        dynamic = true;
      }
      return;
    }
    n.forEachChild(walk);
  };
  if (ts.isJsxElement(node)) node.children.forEach(walk);
  return { text: parts.join(" ").replace(/\s+/g, " "), dynamic };
}

function isControl(node: ts.JsxElement): boolean {
  const tag = node.openingElement.tagName.getText(node.getSourceFile());
  if (tag === "button" || tag === "a" || tag === "Button" || tag === "Link") return true;
  if (/Button$/.test(tag)) return true;
  // Anything a person clicks is a control, whatever it is built from.
  return node.openingElement.attributes.properties.some(p =>
    ts.isJsxAttribute(p) && p.name.getText(node.getSourceFile()) === "onClick");
}

test("no button or link is labelled with a bare verb", () => {
  const offenders: string[] = [];
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if (ts.isJsxElement(node) && isControl(node)) {
        const label = labelOf(node);
        if (!label.dynamic && BARE.has(label.text.toLowerCase())) {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart());
          offenders.push(`${file}:${line + 1}: "${label.text}"`);
        }
      }
      node.forEachChild(visit);
    };
    visit(source);
  }
  assert.deepEqual(offenders, [],
    `labels that do not say what they do:\n  ${offenders.join("\n  ")}\n`
      + 'say the outcome instead -- "Save location", "Continue to secure payment"');
});

test("the labels that carry money or commitment name it", () => {
  // The ones where a vague label costs the most: a person should never press
  // something that spends their money without the button saying so.
  const checkout = readFileSync("components/pay/checkout-button.tsx", "utf8");
  assert.match(checkout, /Continue to secure payment/,
    "the checkout button no longer names what it does");
});

test("the onboarding step buttons name their destination", () => {
  // The three onboarding flows read their label out of a NEXT_LABELS array, so
  // the JSX check above sees a computed expression and waves them through. The
  // labels still have to hold up, and the array still has to line up with the
  // steps -- one label per step that has a next one.
  for (const role of ["customer", "driver", "merchant"]) {
    const file = `components/onboarding/${role}-onboarding.tsx`;
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const arrays = new Map<string, string[]>();
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
        && node.initializer && ts.isArrayLiteralExpression(node.initializer)) {
        const items = node.initializer.elements;
        if (items.every(ts.isStringLiteral)) {
          arrays.set(node.name.text, items.map(i => (i as ts.StringLiteral).text));
        }
      }
      node.forEachChild(visit);
    };
    visit(source);

    const steps = arrays.get("STEPS");
    const labels = arrays.get("NEXT_LABELS");
    assert.ok(steps, `${file}: no STEPS array found`);
    assert.ok(labels, `${file}: no NEXT_LABELS array found`);
    assert.equal(labels.length, steps.length - 1,
      `${file}: ${labels.length} labels for ${steps.length} steps -- every step`
      + " but the last needs one, and the last one's button says its own thing");
    for (const label of labels) {
      assert.ok(!BARE.has(label.toLowerCase()),
        `${file}: "${label}" does not say where it goes`);
      // A step name on its own is a progress chip, not a sentence.
      assert.ok(!steps.includes(label),
        `${file}: "${label}" is a step name, which reads as a chip and not as`
        + ' an action -- say "Continue to your vehicle", not "Vehicle"');
    }
  }
});
