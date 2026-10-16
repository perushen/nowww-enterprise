import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { productDetail, storefrontBrowseOrder, storefrontImage, storefrontSelection } from "../lib/storefront-design";

const products = [
  { id: "milk", name: "Full Cream Milk 2L", price: 36.99, aisle: "Dairy & eggs", imageUrl: "/logos/freshstop.svg" },
  { id: "rice", name: "Basmati Rice 2kg", price: 89.99, aisle: "Pantry" },
  { id: "chicken", name: "Full Chicken", price: 149.99, aisle: "Fast food" },
  { id: "onions", name: "Brown Onions 2kg", price: 34.99, aisle: "Fresh produce" },
  { id: "potatoes", name: "Potatoes 2kg", price: 39.99, aisle: "Fresh produce" },
  { id: "rice-cakes", name: "Rice Cakes 100g", price: 19.99, aisle: "Snacks" },
];

test("search intersects the selected aisle rather than overriding it", () => {
  assert.deepEqual(storefrontSelection(products, "rice", "Pantry", "store").map(p => p.id), ["rice"]);
  assert.deepEqual(storefrontSelection(products, "rice", "Snacks", "store").map(p => p.id), ["rice-cakes"]);
  assert.deepEqual(storefrontSelection(products, "rice", "Fresh produce", "store"), []);
  assert.deepEqual(storefrontSelection(products, "rice", "All", "store").map(p => p.id), ["rice", "rice-cakes"]);
});

test("price and name sorting leave the source catalogue and prices unchanged", () => {
  const before = structuredClone(products);
  assert.deepEqual(storefrontSelection(products, "", "All", "price-low").map(p => p.id), ["rice-cakes", "onions", "milk", "potatoes", "rice", "chicken"]);
  assert.deepEqual(storefrontSelection(products, "", "All", "price-high").map(p => p.id), ["chicken", "rice", "potatoes", "milk", "onions", "rice-cakes"]);
  assert.deepEqual(storefrontSelection(products, "", "All", "name").map(p => p.id), ["rice", "onions", "chicken", "milk", "potatoes", "rice-cakes"]);
  assert.deepEqual(products, before);
});

test("store order keeps the catalogue sequence and original object identities", () => {
  const selected = storefrontSelection(products, "", "All", "store");
  assert.deepEqual(selected.map(p => p.id), products.map(p => p.id));
  selected.forEach((p, index) => assert.equal(p, products[index]));
});

test("pilot browse presentation preserves every product ID, price and object", () => {
  const before = structuredClone(products);
  const ordered = storefrontBrowseOrder(products, "vendor_foodlovers_proposal", true);
  assert.deepEqual(ordered.slice(0, 2).map(p => p.id), ["onions", "potatoes"]);
  assert.deepEqual(ordered.map(p => [p.id, p.price]).sort(), products.map(p => [p.id, p.price]).sort());
  ordered.forEach(p => assert.equal(p, products.find(source => source.id === p.id)));
  assert.deepEqual(products, before);
  assert.equal(storefrontBrowseOrder(products, "vendor_foodlovers_proposal", false), products);
});

test("actual supplied photography takes precedence over illustrative images", () => {
  const photo = { name: "Brown Onions 2kg", price: 34.99, imageUrl: "https://merchant.example/onions.jpg" };
  assert.deepEqual(storefrontImage(photo, true), { src: photo.imageUrl, illustration: false });
  assert.deepEqual(storefrontImage(photo, false), { src: photo.imageUrl, illustration: false });
});

test("merchant logos do not become product photos and fallback is pilot-only", () => {
  const logo = { name: "Brown Onions 2kg", price: 34.99, imageUrl: "/logos/foodlovers.svg" };
  assert.equal(storefrontImage(logo, false), null);
  assert.deepEqual(storefrontImage(logo, true), { src: "/images/storefront/brown-onions.webp", illustration: true });
  assert.equal(storefrontImage({ name: "Unmapped product", price: 10 }, true), null);
});

test("cooked chicken illustration excludes raw whole chicken and meal combinations", () => {
  for (const name of ["Full Chicken", "Full Cooked Chicken", "Whole Roast Chicken"]) {
    assert.deepEqual(storefrontImage({ name, price: 149.99 }, true), { src: "/images/storefront/roast-chicken.webp", illustration: true });
  }
  for (const name of ["Whole Chicken", "Raw Whole Chicken", "Whole Chicken 1kg", "Full Chicken & 4 Seeded Rolls & 4 Small Chips", "Full Chicken Combo"]) {
    assert.equal(storefrontImage({ name, price: 149.99 }, true), null, name);
  }
});

test("exact confirmation suffix is removed without deleting useful product detail", () => {
  assert.equal(productDetail("Free-range eggs. Price and stock await merchant confirmation."), "Free-range eggs.");
  assert.equal(productDetail("Ready to serve. Demonstration selection. Price and stock await merchant confirmation.  "), "Ready to serve.");
  assert.equal(productDetail("Demonstration selection. Price and stock await merchant confirmation."), null);
  assert.equal(productDetail("Price and stock await merchant confirmation."), null);
  assert.equal(productDetail(null), null);
});

test("similar wording and a confirmation sentence inside useful text are retained", () => {
  const detail = "Price and stock await merchant confirmation. Pack contains six eggs.";
  assert.equal(productDetail(detail), detail);
  assert.equal(productDetail("Price and stock confirmed by the merchant."), "Price and stock confirmed by the merchant.");
});

test("opening shelves stay complete and stable when new images are added", () => {
  const shelves = JSON.parse(readFileSync(new URL("../scripts/fixtures/storefront-opening-products.json", import.meta.url), "utf8")) as Record<string, {name: string; price: number}[]>;
  for (const [merchantId, shelf] of Object.entries(shelves)) {
    const catalogue = [{name: "Additional product", price: 1}, ...[...shelf].reverse()];
    const ordered = storefrontBrowseOrder(catalogue, merchantId, true);
    assert.deepEqual(ordered.slice(0,24).map(p => p.name), shelf.map(p => p.name));
    for (const product of ordered.slice(0,24)) {
      assert.ok(storefrontImage(product, true)?.src, product.name);
      assert.equal(storefrontImage(product, false), null);
    }
  }
});

test("meal and pantry images map to their exact products", () => {
  for (const [name, file] of [["1/4 Chicken","quarter-chicken"],["2-Piece Tuesday","two-piece-chicken-chips"],["5 Chicken Strips & Chips","chicken-strips-chips"],["5 Chicken Strips & Spicy Rice","chicken-strips-rice"],["Adhesive Plasters 20 pack","adhesive-plasters"],["Aluminium Foil 10m","aluminium-foil"],["Amasi 2L","amasi"],["Antiseptic Liquid 100ml","antiseptic-liquid"],["Apple Juice 1L","apple-juice"],["Apples 1kg","apples"],["Avocados 2 pack","avocados"],["Baked Beans 410g","baked-beans"],["Bananas 1kg","bananas"],["Bath Soap 100g","bath-soap"],["Beef Biltong 100g","beef-biltong"],["Beef Burger","beef-burger"],["Beef Pie","beef-pie"],["Beef Snack Burger","beef-snack-burger"],["100% Orange Juice 2L","orange-juice"],["Almond Milk 1L","almond-milk"],["Apricot Chutney 470g","apricot-chutney"],["Apricot Jam 450g","apricot-jam"],["Aubergines 500g","aubergines"],["Avocados 4 pack","avocados"],["BBQ Sauce 500ml","bbq-sauce"],["Baby Marrows 500g","baby-marrows"],["Baby Spinach 200g","baby-spinach"],["Basmati Rice 1kg","basmati-rice"],["Basmati Rice 2kg","basmati-rice"]]) {
    assert.deepEqual(storefrontImage({name, price: 10}, true), {src: `/images/storefront/${file}.webp`, illustration: true});
  }
  for (const name of ["5 Chicken Strips", "2-Piece Chicken", "Beef Burger Combo", "Almond Milk Chocolate 1L", "Raw Chicken Quarter", "constructor", "__proto__"]) {
    assert.equal(storefrontImage({name, price:10}, true), null, name);
  }
});
