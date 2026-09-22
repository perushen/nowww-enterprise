import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import { detectGravity, gravityInstruction, NOAH_PERSONALITY } from "@/lib/tone";
import { detectSafety } from "@/lib/safety";
import { plainReply, systemFor } from "@/lib/ai/noah";

/**
 * §7: Noah may be lightly funny, and must never be funny in the moments the
 * directive names -- emergencies, payment problems, safety, complaints, grief,
 * distress, illness, late orders.
 *
 * A personality asked for in a prompt cannot be tested. These test the parts
 * that are not requests: what Noah is actually told on a given turn, and what
 * the server allows through regardless of what the model answered.
 */

test("a heavy moment is recognised for what it is", () => {
  const cases: Array<[string, string]> = [
    ["My mother passed away and I need catering for Saturday", "grief"],
    ["I can't cope today, please just sort out food", "distress"],
    ["I'm in hospital, can you send me something to eat", "medical"],
    ["You charged me twice for last night's order", "payment"],
    ["Where is my order, I've been waiting an hour", "delay"],
    ["This is unacceptable, the driver was rude", "complaint"],
  ];
  for (const [message, expected] of cases) {
    assert.equal(detectGravity(message), expected, message);
  }
});

test("an ordinary request is left light", () => {
  // Every one of these carries a word from a signal list without its weight.
  // A false positive here costs a stiff, joyless answer to a cheerful question.
  const ordinary = [
    "I'm starving, what's good near me",
    "My phone died so I'm on my laptop, need dinner for two",
    "Something for a late night snack",
    "I'm dying to try that new burger place",
    "Order me the usual",
    "Ride to the airport at six please",
    "I'm sick of cooking, order me a curry",
  ];
  for (const message of ordinary) {
    assert.equal(detectGravity(message), null, message);
  }
});

test("the grave human losses outrank a billing question in the same sentence", () => {
  // A message about a funeral that also mentions a refund is about the funeral.
  // Both halves have to match on their own, or this proves nothing about the
  // ordering -- which is how the first version of this test passed while the
  // signals were deliberately reordered underneath it.
  assert.equal(detectGravity("I need a refund for the cake"), "payment");
  assert.equal(detectGravity("My father died on Friday"), "grief");
  assert.equal(
    detectGravity("My father died on Friday, and I need a refund for the cake"),
    "grief");
});

test("the commonest way to ask for money back is recognised", () => {
  // "I need a refund" matched nothing until the ordering test above was made
  // honest enough to notice. It is the plainest phrasing of the most common
  // payment complaint there is.
  for (const message of ["I need a refund", "Can I get my money back",
    "I want my money back", "Has it been refunded yet"]) {
    assert.equal(detectGravity(message), "payment", message);
  }
});

test("an emergency never reaches Noah's reasoning at all", () => {
  // The tone check is for moments where commerce is still the right answer.
  // Anything truly urgent is intercepted earlier and more firmly, and the
  // customer's words are never sent to a third-party model.
  for (const message of ["Someone is following me", "My son is not breathing"]) {
    assert.ok(detectSafety(message), `safety must intercept: ${message}`);
  }
});

test("Noah is told about the moment, not just told to stop joking", () => {
  const plain = systemFor(null);
  assert.match(plain, /WHO YOU ARE/, "the disposition is always present");
  assert.doesNotMatch(plain, /THIS TURN/,
    "an ordinary turn must not carry a gravity note");

  const heavy = systemFor("delay");
  assert.ok(heavy.startsWith(plain),
    "the gravity note is added to the instructions, never a replacement for them");
  assert.match(heavy, /THIS TURN: The customer is waiting on an order/);
  assert.match(heavy, /Drop all humour/);
  // The costliest thing a model could say to somebody chasing a late order.
  assert.match(heavy, /Do not say you have refunded, cancelled, fixed, escalated or dispatched/);
});

test("every context has a note that names it", () => {
  const seen = new Set<string>();
  for (const gravity of ["grief", "distress", "medical", "payment", "delay", "complaint"] as const) {
    const note = gravityInstruction(gravity);
    assert.match(note, /^THIS TURN: /, gravity);
    assert.match(note, /Drop all humour/, gravity);
    assert.ok(!seen.has(note), `${gravity} reuses another context's wording`);
    seen.add(note);
  }
});

test("Noah does not claim to be a person", () => {
  assert.match(NOAH_PERSONALITY, /You are software/);
  assert.match(NOAH_PERSONALITY, /never claim to be a person/);
  assert.match(NOAH_PERSONALITY, /never claim to have done something you\nhave not done/);
});

test("what the prompt forbids, the server removes", () => {
  // Asking a model not to use emoji is a request. A customer whose order never
  // arrived must not be answered with a thumbs-up because the model forgot.
  assert.equal(plainReply("Sorted 👍 your order is on the way"),
    "Sorted your order is on the way");
  assert.equal(plainReply("**Two options** for you"), "Two options for you");
  assert.equal(plainReply("### Dinner\n- Pizza\n- Pasta"), "Dinner Pizza Pasta");
  assert.equal(plainReply("Try the `Chicken Twister` combo"), "Try the Chicken Twister combo");
  assert.equal(plainReply("  Spaced   out \n\n reply  "), "Spaced out reply");
});

test("removing the formatting does not damage the sentence", () => {
  // Prices, punctuation and the way South Africans write an amount all survive.
  for (const line of [
    "That comes to R249.90 for the two of them.",
    "I could not find gluten-free bread - please confirm with the merchant.",
    "Do you want it hot, or a quick snack?",
    "The 2 x 500ml bottles are in stock.",
    "Pick-up is at Gateway; drop-off at King Shaka.",
  ]) {
    assert.equal(plainReply(line), line, line);
  }
});

test("there is one Noah, not one per endpoint", () => {
  // Noah's character was written out three times: the live reasoning prompt,
  // the suggestions endpoint, and a lib/noah.ts nobody imported that described
  // a different person entirely -- "warm, polished, efficient" -- and offered
  // HOTEL and FLIGHT bookings this platform cannot dispatch. Dead code that
  // asserts a personality is worse than dead code, because the next person
  // reads it and believes it.
  //
  // So: every prompt that tells a model it is Noah interpolates the one
  // disposition. Checked inside the template literal rather than anywhere in
  // the file, because a leftover import satisfies a search for the name while
  // the prompt below it says something else entirely -- which is exactly how
  // the first version of this test passed with the drift planted.
  const files = execFileSync("git", ["ls-files", "app", "lib"],
    { encoding: "utf8" }).split("\n").filter(f => f.endsWith(".ts"));
  const prompts: string[] = [];
  const adrift: string[] = [];

  for (const file of files) {
    const text = readFileSync(file, "utf8");
    if (!text.includes("You are Noah")) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      const isTemplate = ts.isTemplateExpression(node)
        || ts.isNoSubstitutionTemplateLiteral(node);
      if (isTemplate && node.getText(source).includes("You are Noah")) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart());
        const where = `${file}:${line + 1}`;
        prompts.push(where);
        // The disposition has to be substituted INTO this prompt.
        const carries = ts.isTemplateExpression(node)
          && node.templateSpans.some(span => ts.isIdentifier(span.expression)
            && span.expression.text === "NOAH_PERSONALITY");
        if (!carries) adrift.push(where);
        return;
      }
      node.forEachChild(visit);
    };
    visit(source);
  }

  assert.ok(prompts.length >= 2,
    "expected to find Noah's prompts; the check has stopped looking at them");
  assert.deepEqual(adrift, [],
    "these tell a model it is Noah without interpolating the one disposition,"
    + ` so his character will drift between them:\n  ${adrift.join("\n  ")}\n`
    + 'import NOAH_PERSONALITY from "@/lib/tone" and put ${NOAH_PERSONALITY} in the prompt');
});
