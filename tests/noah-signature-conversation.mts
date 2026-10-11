import test from "node:test";
import assert from "node:assert/strict";
import { signatureMealTurn, freshStopListClarification, resolvedShoppingMessage } from "../lib/noah-signature";

const curry = "Get me everything I need to make the best mutton curry for Sunday lunch";
test("Sunday lunch asks one material question at a time without inventing a basket", () => {
  const turn = signatureMealTurn(curry, [])!;
  assert.equal(turn.needsClarification, true);
  assert.equal(turn.questions.length, 1);
  assert.match(turn.reply, /How many/);
  assert.doesNotMatch(turn.reply, /rice, bread, or bunny chow/);
  const side = signatureMealTurn("Eight people", [curry])!;
  assert.equal(side.questions.length, 1);
  assert.match(side.reply, /rice, bread, or bunny chow/);
  assert.doesNotMatch(side.reply, /Rice it is|Bread it is|Bunny chow it is/, "An assumed side must not sound like a customer choice");
});
test("curry conversation retains servings, pantry, restrictions and exact choices", () => {
  const history = [curry, "For eight people, rice. I already have oil", "Curry pieces, ice cream"];
  const turn = signatureMealTurn(history[2], history.slice(0, 2))!;
  assert.equal(turn.needsClarification, false);
  assert.equal(turn.request.people, 8);
  assert.equal(turn.request.options.accompaniment, "rice");
  assert.equal(turn.request.options.meatCut, "curry_pieces");
  assert.equal(turn.request.options.dessertChoice, "ice_cream");
  assert.equal(turn.request.wantsMethod, true);
  assert.deepEqual(turn.request.ownedIngredients, ["oil"]);
  const adjusted = signatureMealTurn("Actually make it for twelve, halal please", history)!;
  assert.equal(adjusted.request.people, 12);
  assert.equal(adjusted.request.options.halaal, true);
});
test("leg and bunny choices are explicit and a no-dessert decision is preserved", () => {
  const turn = signatureMealTurn("Leg, no dessert", [curry, "Six people, bunny chow"] )!;
  assert.equal(turn.needsClarification, false);
  assert.equal(turn.request.options.accompaniment, "bunny");
  assert.equal(turn.request.options.meatCut, "leg");
  assert.equal(turn.request.options.dessertChoice, "none");
});
test("braai asks for useful choices and does not re-ask answered questions", () => {
  const root = "Get me everything for a braai";
  assert.equal(signatureMealTurn(root, [])!.questions.length, 1);
  const next = signatureMealTurn("Ten people, classic mix", [root])!;
  assert.match(next.reply, /Which sides/);
  const done = signatureMealTurn("Pap, chakalaka, rolls and potato salad. Ice cream", [root, "Ten people, classic mix"])!;
  assert.equal(done.needsClarification, false);
  assert.equal(done.request.people, 10);
  assert.deepEqual(done.request.options.braaiMeats, ["boerewors", "lamb_chops", "chicken"]);
  assert.deepEqual(done.request.options.braaiSides, ["pap", "rolls", "potato_salad", "chakalaka"]);
});
test("alternatives, invalid counts and unrelated requests cannot silently select a meal", () => {
  assert.equal(signatureMealTurn("Rice or bread, for eight", [curry])!.needsClarification, true);
  assert.equal(signatureMealTurn("For 80 people, rice", [curry])!.needsClarification, true);
  assert.equal(signatureMealTurn("For 8 or 10 people, rice", [curry])!.needsClarification, true);
  assert.equal(signatureMealTurn("Get me milk and eggs", [curry]), null);
  assert.equal(signatureMealTurn("I need a taxi", [curry]), null);
  assert.equal(signatureMealTurn("braai for 6", []), null, "explicit legacy requests retain the existing planner");
});
test("ambiguous medicine name requires product and pack confirmation", () => {
  const list = "Get me a full chicken, a 2L Coke, snowballs and 2L milk, vanilla Haagen Dazs and some panadas, Gaviscon";
  assert.match(freshStopListClarification(list, [])!, /Panado/);
  assert.equal(resolvedShoppingMessage("Yes", [list]), "Yes");
  assert.match(freshStopListClarification("Yes, Panado", [list])!, /pack size/);
  assert.match(freshStopListClarification("Yes, Panado 24 tablets", [list])!, /Gaviscon form and pack/);
  const history = [list, "Yes, Panado 24 tablets"];
  assert.equal(freshStopListClarification("Gaviscon 200ml oral suspension", history), null);
  assert.match(resolvedShoppingMessage("Gaviscon 200ml oral suspension", history), /Panado 24 tablets/);
  assert.match(resolvedShoppingMessage("Gaviscon 200ml oral suspension", history), /Gaviscon oral suspension 200ml/);
});
