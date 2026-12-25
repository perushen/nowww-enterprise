import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, planImport, importTemplate, ImportError, MAX_IMPORT_ROWS } from "../lib/merchant-import";

/**
 * A catalogue import decides prices, so the rules it applies must be the
 * server's rules and not a second set that happens to agree today.
 */

const GROCER = ["GROCERY"];
const csv = (...lines: string[]) => lines.join("\n");

test("a comma inside a quoted name does not become a column", () => {
  // The reason a real parser exists: "Rice, 2kg" split on commas shifts every
  // later column, so the name becomes a price and either fails confusingly or
  // imports at a number nobody typed.
  const rows = parseCsv('name,price\n"Rice, 2kg",49.99\n');
  assert.deepEqual(rows[1], ["Rice, 2kg", "49.99"]);
});

test("doubled quotes, CRLF and a byte order mark all survive", () => {
  const rows = parseCsv('﻿name,price\r\n"He said ""hi""",5.00\r\n');
  assert.deepEqual(rows[0], ["name", "price"]);
  assert.deepEqual(rows[1], ['He said "hi"', "5.00"]);
});

test("a file with no trailing newline still has its last row", () => {
  const rows = parseCsv("name,price\nMilk,20.00");
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1], ["Milk", "20.00"]);
});

test("prices people actually type are read, not guessed", () => {
  const { products, problems } = planImport(
    csv("name,price,category", 'Rice,"R 49,99",Grocery', 'Bread,"1 299,00",Grocery', "Milk,R20.50,Grocery"),
    GROCER);
  assert.deepEqual(problems, [], JSON.stringify(problems));
  assert.equal(products[0].price, 49.99);
  assert.equal(products[1].price, 1299);
  assert.equal(products[2].price, 20.5);
});

test("an unreadable price fails rather than importing as something", () => {
  const { products, problems } = planImport(
    csv("name,price,category", "Mystery,about twenty,Grocery"), GROCER);
  assert.equal(products.length, 0);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].line, 2);
});

test("row numbers match what the merchant sees in their editor", () => {
  const { problems } = planImport(
    csv("name,price,category", "Good,10.00,Grocery", "Bad,-5,Grocery"), GROCER);
  // Header is line 1, first product line 2, so the bad one is line 3.
  assert.equal(problems[0].line, 3);
});

test("a category the store is not approved for is refused", () => {
  // The rule that stops a grocer quietly listing something it may not sell.
  const { products, problems } = planImport(
    csv("name,price,category", "Whisky,299.00,Beauty"), GROCER);
  assert.equal(products.length, 0);
  assert.equal(problems.length, 1);
});

test("the same product twice in one file names both lines", () => {
  const { products, problems } = planImport(
    csv("name,price,category", "Milk,20.00,Grocery", "milk,25.00,Grocery"), GROCER);
  assert.equal(products.length, 1);
  assert.match(problems[0].reason, /line 2/);
});

test("available defaults to true, because importing a price list means selling it", () => {
  // Stated rather than defaulted: validateProduct would store false, and the
  // merchant would upload a catalogue and see an empty shop.
  const { products } = planImport(csv("name,price,category", "Milk,20.00,Grocery"), GROCER);
  assert.equal(products[0].available, true);
  const off = planImport(csv("name,price,category,available", "Milk,20.00,Grocery,no"), GROCER);
  assert.equal(off.products[0].available, false);
});

test("columns may be in any order and any casing", () => {
  const { products, problems } = planImport(
    csv("Category,NAME,Price", "Grocery,Milk,20.00"), GROCER);
  assert.deepEqual(problems, []);
  assert.equal(products[0].name, "Milk");
});

test("a missing required column is refused with the column named", () => {
  assert.throws(() => planImport(csv("name,category", "Milk,Grocery"), GROCER),
    (e: unknown) => e instanceof ImportError && /price/.test(e.message));
});

test("an empty file and a header-only file are both refused", () => {
  assert.throws(() => planImport("", GROCER), ImportError);
  assert.throws(() => planImport("name,price,category\n", GROCER), ImportError);
});

test("a file beyond the row limit is refused before any work", () => {
  const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `Item ${i},10.00,Grocery`);
  assert.throws(() => planImport(csv("name,price,category", ...rows), GROCER),
    (e: unknown) => e instanceof ImportError && e.status === 413);
});

test("the price rules are the server's own, not a copy", () => {
  // validateProduct refuses below R0.50, above R100,000, and more than two
  // decimals. If the importer ever grows its own rules these stop agreeing.
  const { problems } = planImport(csv("name,price,category",
    "Cheap,0.10,Grocery", "Rich,200000.00,Grocery", "Precise,10.999,Grocery"), GROCER);
  assert.equal(problems.length, 3, JSON.stringify(problems));
});

test("the template it hands out is a file it would itself accept", () => {
  // A template that fails its own importer is how a merchant's first attempt
  // fails for a reason that is entirely ours.
  const { products, problems } = planImport(importTemplate(), GROCER);
  assert.deepEqual(problems, [], JSON.stringify(problems));
  assert.equal(products.length, 2);
});

test("an unquoted decimal comma is named for what it is", () => {
  // `Rice,R 49,99,Grocery` is four fields, so the category becomes "99" and
  // the merchant is told to choose a supported category -- true, and useless.
  const { problems } = planImport(
    csv("name,price,category", "Rice,R 49,99,Grocery"), GROCER);
  assert.equal(problems.length, 1);
  assert.match(problems[0].reason, /must be in quotes/);
});

test("description and aisle import when the file has them, and only then", () => {
  const withBoth = planImport(csv(
    "name,price,category,description,aisle",
    'Rice,49.99,Grocery,"Long grain, 2kg",pantry',
    "Coke 2L,32.00,Grocery,,Beverages",
  ), GROCER);
  assert.deepEqual(withBoth.problems, [], JSON.stringify(withBoth.problems));
  assert.equal(withBoth.products[0].description, "Long grain, 2kg");
  // Matched without regard to case, stored in the shared list's spelling.
  assert.equal(withBoth.products[0].aisle, "Pantry");
  // An empty cell clears rather than storing an empty string.
  assert.equal(withBoth.products[1].description, null);

  // A four-column file from before these columns existed imports as it did.
  const old = planImport(csv("name,price,category,available", "Milk,20.00,Grocery,true"), GROCER);
  assert.deepEqual(old.problems, []);
  assert.equal(old.products[0].description, null);
  assert.equal(old.products[0].aisle, null);
});

test("an aisle outside the shared list is named by line, not invented", () => {
  // Free text per merchant is how one town ends up with "Cool drinks" and
  // "Beverages" side by side, so an unknown aisle fails the whole file.
  const { products, problems } = planImport(csv(
    "name,price,category,aisle", "Milk,20.00,Grocery,Dairy fridge"), GROCER);
  assert.equal(products.length, 0);
  assert.equal(problems[0].line, 2);
  assert.match(problems[0].reason, /aisle from the list/);
});

test("malformed money syntax is never silently converted to another price", () => {
  const invalid = ["1 2.00", "1,2,3", "1,299", "0x20", "2e2", "1\t2", "R 1 23,45", "10.000", "1,234,56"];
  for (const price of invalid) {
    const result = planImport(csv("name,price,category", `Milk,"${price}",Grocery`), GROCER);
    assert.equal(result.products.length, 0, price);
    assert.equal(result.problems.length, 1, price);
  }
});

test("explicit unknown availability never defaults to saleable", () => {
  for (const value of ["maybe", "off", "flase", "2"]) {
    const result = planImport(csv("name,price,category,available", `Milk,20.00,Grocery,${value}`), GROCER);
    assert.equal(result.products.length, 0, value);
    assert.equal(result.problems.length, 1, value);
    assert.match(result.problems[0].reason, /availability/i);
  }
});

test("duplicate recognized headers are refused rather than selecting the last price", () => {
  assert.throws(() => planImport(csv("name,price,PRICE,category", "Milk,20,200,Grocery"), GROCER),
    e => e instanceof ImportError && /duplicate.*price/i.test(e.message));
});

test("unclosed or misplaced quote syntax is refused with physical line number", () => {
  for (const text of [
    'name,price,category\nMilk,20,Grocery\n"Bread,30,Grocery',
    'name,price,category\n"Milk"x,20,Grocery',
    'name,price,category\nMil"k,20,Grocery',
  ]) {
    assert.throws(() => planImport(text, GROCER), e => e instanceof ImportError && /line [23]/i.test(e.message));
  }
});

test("blank lines and embedded quoted newlines preserve the actual error location", () => {
  const result = planImport('name,price,category,description\r\n\r\nMilk,20,Grocery,"fresh\r\nfull cream"\r\nBread,-10,Grocery,\r\n', GROCER);
  assert.equal(result.products[0].description, "fresh\r\nfull cream");
  assert.equal(result.problems[0].line, 5);
});

test("explicitly formatted whole and decimal prices remain supported", () => {
  const cases: [string, number][] = [
    ["20", 20], ["R 20,5", 20.5], ["1 299,00", 1299], ["1 299.50", 1299.5],
    ["1,299.00", 1299], ["1 299,50", 1299.5], ["R0.50", 0.5],
  ];
  for (const [price, expected] of cases) {
    const result = planImport(csv("name,price,category", `Milk,"${price}",Grocery`), GROCER);
    assert.deepEqual(result.problems, [], price);
    assert.equal(result.products[0].price, expected, price);
  }
});
