import assert from "node:assert/strict";
import test from "node:test";
import { catalogueWords, derivedForms, matchesQuery, scoreProduct } from "@/lib/agent/catalogue-words";

/**
 * The search that runs when Noah's reasoning is off, which is the default and
 * therefore what the pilot runs on.
 *
 * It scored a product by how many of the customer's words appeared in its name,
 * as an exact substring. Measured against the 162 seeded product names, a
 * shopper typing a plural found an empty shelf: "burgers" matched none of the
 * fifteen burgers, "rolls" none of the seven rolls, "buckets" none of the four.
 */

const NAMES = ["Beef Burger", "Beef Snack Burger", "Boerewors Roll", "Bread Roll",
  "Small Chips", "Chip roti", "Cheese Slice", "Chocolate Sundae", "9 Piece Bucket",
  "Chicken curry & rice", "Disposable lighter", "Firelighters", "Cappuccino",
  "Aero Milk Chocolate Slab", "Bluff Meat Supply Boerewors 500g",
  "CliniHealth HIV Test Kit Singles", "Skittles Fruit 38g",
  "Kitten Soft Toilet Paper 2-Ply 4s", "OCB Premium Slim Rolling Papers & Tips",
  "Fini Rollers Sour Strawberry 20g"];

const found = (query: string) => {
  const words = catalogueWords(query);
  return NAMES.filter((name) => scoreProduct(words, name + " grocery") > 0);
};

test("a plural finds the thing it is the plural of", () => {
  assert.deepEqual(found("burgers"), ["Beef Burger", "Beef Snack Burger"]);
  assert.deepEqual(found("I need rolls for a braai"), ["Boerewors Roll", "Bread Roll"]);
  assert.deepEqual(found("buckets"), ["9 Piece Bucket"]);
  assert.deepEqual(found("curries"), ["Chicken curry & rice"]);
  assert.deepEqual(found("slices"), ["Cheese Slice"]);
  assert.deepEqual(found("sundaes"), ["Chocolate Sundae"]);
  assert.deepEqual(found("cappuccinos"), ["Cappuccino"]);
  // Firelighters was already found as a substring; the single lighter was not.
  assert.deepEqual(found("lighters"), ["Disposable lighter", "Firelighters"]);
});

test("a singular still finds a plural label", () => {
  assert.deepEqual(found("chip"), ["Small Chips", "Chip roti"]);
});

test("nothing that used to be found is lost", () => {
  // The word AS TYPED still matches anywhere in the name, which is what makes
  // these work. South Africans type "wors" and "choc", and both must keep
  // finding what they mean.
  assert.deepEqual(found("wors"),
    ["Boerewors Roll", "Bluff Meat Supply Boerewors 500g"]);
  assert.deepEqual(found("choc"), ["Chocolate Sundae", "Aero Milk Chocolate Slab"]);
  assert.deepEqual(found("burger"), ["Beef Burger", "Beef Snack Burger"]);
});

test("a stem loose in the middle of a name is not a match", () => {
  // Measured, not imagined: with derived forms matched by substring, "kits"
  // yielded "kit", and "kit" is inside Skittles and Kitten. Anchoring a DERIVED
  // form to a whole word is what keeps this honest.
  assert.deepEqual(found("test kits"), ["CliniHealth HIV Test Kit Singles"]);
  // And "rolls" finds rolls, not rolling papers.
  for (const name of ["OCB Premium Slim Rolling Papers & Tips", "Fini Rollers Sour Strawberry 20g"]) {
    assert.ok(!found("rolls").includes(name), `"rolls" dragged in ${name}`);
  }
});

test("only the derived forms are derived", () => {
  // The word as typed is excluded, because it is matched by the other rule.
  assert.deepEqual(derivedForms("burgers").sort(), ["burger"]);
  assert.deepEqual(derivedForms("burger").sort(), ["burgers"]);
  assert.deepEqual(derivedForms("curries").sort(), ["curry"]);
  assert.deepEqual(derivedForms("curry").sort(), ["curries", "currys"]);
  assert.deepEqual(derivedForms("boxes").sort(), ["box"]);
  assert.deepEqual(derivedForms("box").sort(), ["boxes"]);
  // Not every trailing s is a plural, and a two-letter stem matches everything.
  assert.deepEqual(derivedForms("glass").sort(), []);
  assert.deepEqual(derivedForms("gas").sort(), []);
});

test("words too short to mean anything are not searched", () => {
  assert.deepEqual(catalogueWords("I need a 2L of Coke"), ["need", "coke"]);
  assert.deepEqual(catalogueWords(""), []);
});

/**
 * The filter box on a merchant's page, which is the search a shopper uses while
 * standing in the store. It matched the whole query as one literal substring.
 */
const STORE = "Beef Snack Burger | flame-grilled patty on a sesame roll | Hot food";

test("every word narrows the shelf instead of emptying it", () => {
  // The words are all there, just not adjacent. This found nothing.
  assert.ok(matchesQuery("beef burger", STORE));
  assert.ok(matchesQuery("burger sesame", STORE));
  assert.ok(matchesQuery("hot beef", STORE));
  // And the plural hole was here too.
  assert.ok(matchesQuery("burgers", STORE));
  assert.ok(matchesQuery("patties", STORE));
});

test("a word that is not there still rules the product out", () => {
  assert.ok(!matchesQuery("beef chicken", STORE), "an absent word must exclude");
  assert.ok(!matchesQuery("vegan", STORE));
  assert.ok(!matchesQuery("burger chicken", STORE));
});

test("partial typing still filters, rather than clearing the shelf", () => {
  for (const typed of ["b", "be", "bee", "beef", "beef ", "beef b", "beef bur"]) {
    assert.ok(matchesQuery(typed, STORE), `typing "${typed}" emptied the store`);
  }
  // Including a query with no searchable word in it at all.
  assert.ok(matchesQuery("2l", "Coca-Cola 2L bottle"));
  assert.ok(!matchesQuery("2l", STORE));
});
