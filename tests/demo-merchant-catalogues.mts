import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { DEMO_MERCHANT_RANGES, FOODLOVERS_DEMO_ITEMS, FRESHSTOP_DEMO_ITEMS, assertDemoCatalogueTarget } from "../scripts/demo-merchant-catalogues";
import { isAisle } from "../lib/aisles";
import { buildListPlan, buildMealPlan, readMealRequest, readShoppingList } from "../lib/meal-plans";
import { routedCatalogue } from "../lib/noah-routing";
import { signatureMealTurn, resolvedShoppingMessage } from "../lib/noah-signature";

const catalogue = DEMO_MERCHANT_RANGES.flatMap(r => r.items.map(p => ({ id: p.id, name: p.name,
  merchant: r.name, vendorId: r.vendorId, category: "grocery", priceCents: Math.round(p.price * 100),
  stockRemaining: null, proposalOnly: true, priceConfirmed: false, servedHot: Boolean(p.hot) })));

test("two broad proposal ranges have unique IDs, valid packs, transparent provenance and no certifications", () => {
  assert.equal(FOODLOVERS_DEMO_ITEMS.length, 279);
  assert.equal(FRESHSTOP_DEMO_ITEMS.length, 110);
  assert.equal(new Set(catalogue.map(p => p.id)).size, catalogue.length);
  for (const range of DEMO_MERCHANT_RANGES) {
    assert.ok(new Set(range.items.map(p => p.aisle)).size >= 10);
    for (const p of range.items) {
      assert.ok(isAisle(p.aisle)); assert.ok(Number.isFinite(p.price) && p.price > 0);
      assert.match(p.description!, /Demonstration selection.*await merchant confirmation/);
      assert.doesNotMatch(p.name, /\bhal+a+l\b|certified/i);
    }
  }
});

test("Sunday curry fills rice, bread and bunny options, for curry pieces and leg, with recipes", () => {
  for (const side of ["rice", "bread", "bunny chow"]) for (const cut of ["curry pieces", "leg"]) {
    const turn = signatureMealTurn(`Eight people, ${side}, ${cut}, vanilla ice cream`, ["Get me everything I need for the best mutton curry for Sunday lunch"])!;
    assert.equal(turn.needsClarification, false);
    const routed = routedCatalogue(`mutton curry for eight`, [], catalogue, "cook");
    const plan = buildMealPlan(turn.request, routed.catalogue);
    assert.deepEqual(plan.missing.filter(p => !p.optional), [], `${side}/${cut}`);
    assert.ok(plan.recipes[0].steps.length >= 4);
    assert.ok(plan.stores.every(s => s.vendorId === "vendor_foodlovers_proposal" && s.proposalOnly));
    assert.ok(plan.stores.flatMap(s => s.items).every(i => i.indicative));
    assert.ok(plan.stores.flatMap(s => s.items).some(i => /vanilla ice cream/i.test(i.name)));
    assert.ok(!plan.stores.flatMap(s => s.items).some(i => /chocolate ice cream/i.test(i.name)));
  }
});

test("explicit dessert flavour is retained, can change, and is missing rather than substituted", () => {
  const source = "Get me everything for a mutton curry";
  const history = [source, "Eight people, rice, curry pieces, vanilla ice cream"];
  const initial = signatureMealTurn(history[1], [source])!;
  assert.equal(initial.request.options.iceCreamFlavour, "vanilla");
  const changed = signatureMealTurn("Chocolate ice cream instead", history)!;
  assert.equal(changed.request.options.iceCreamFlavour, "chocolate");
  const missing = signatureMealTurn("Strawberry ice cream instead", history)!;
  const plan = buildMealPlan(missing.request, routedCatalogue("mutton curry for eight", [], catalogue, "cook").catalogue);
  assert.ok(plan.missing.some(i => i.item === "Strawberry ice cream"));
  assert.ok(!plan.stores.flatMap(s => s.items).some(i => /ice cream/i.test(i.name)));
  const direct = buildMealPlan(readMealRequest("mutton curry for 8 with vanilla ice cream")!, catalogue);
  assert.ok(direct.stores.flatMap(s => s.items).some(i => /vanilla ice cream/i.test(i.name)));
});

test("unavailable flavours and brand wording never authorize a different flavour", () => {
  const source = "Get me everything for a mutton curry";
  for (const dessert of ["pistachio ice cream", "mint choc chip ice cream", "vanilla Haagen Dazs ice cream", "vanilla Häagen-Dazs ice cream", "ice cream strawberry", "ice cream in strawberry"]) {
    const turn = signatureMealTurn(`Eight people, rice, curry pieces, ${dessert}`, [source])!;
    const noVanilla = catalogue.filter(p => !/vanilla/i.test(p.name));
    const plan = buildMealPlan(turn.request, noVanilla);
    assert.ok(plan.missing.some(i => /ice cream/i.test(i.item)), dessert);
    assert.ok(!plan.stores.flatMap(s => s.items).some(i => /ice cream/i.test(i.name)), dessert);
  }
  const branded = signatureMealTurn("Eight people, rice, curry pieces, vanilla Haagen Dazs ice cream", [source])!;
  assert.equal(branded.request.options.iceCreamFlavour, "vanilla");
  const generic = signatureMealTurn("Eight people, rice, curry pieces, some ice cream", [source])!;
  assert.equal(generic.request.options.iceCreamFlavour, undefined);
});

test("braai basket includes food, sides, dessert and fire supplies from Food Lover's", () => {
  const request = readMealRequest("braai for twelve with dessert")!;
  const plan = buildMealPlan(request, routedCatalogue("braai for twelve", [], catalogue, "cook").catalogue);
  assert.deepEqual(plan.missing.filter(p => !p.optional), []);
  const names = plan.stores.flatMap(s => s.items.map(i => i.name)).join(" ");
  assert.match(names, /Nagiah's/); assert.match(names, /Charcoal/); assert.match(names, /Firelighters/);
  assert.ok(plan.stores.every(s => s.vendorId === "vendor_foodlovers_proposal"));
});

test("FreshStop combines its published full chicken with all seven convenience requests", () => {
  const hot = { id: "fs_g2g_full_chicken", name: "Full Chicken", priceCents: 14999,
    merchant: "FreshStop at Astron Umkomaas", vendorId: "vendor_freshstop_umkomaas", category: "grocery",
    proposalOnly: true, priceConfirmed: false, stockRemaining: null, servedHot: true };
  const message = "Get me a full chicken, a 2L Coke, snowballs, 2L milk, vanilla Haagen Dazs, Panado tablets 24 pack and Gaviscon oral suspension 200ml";
  const routed = routedCatalogue(message, [], [...catalogue, hot]);
  assert.ok(routed.catalogue.every(p => p.vendorId === hot.vendorId));
  const request = readShoppingList(resolvedShoppingMessage(message, []))!;
  const plan = buildListPlan(request, routed.catalogue);
  assert.deepEqual(plan.missing, []);
  const names = plan.stores.flatMap(s => s.items.map(i => i.name)).join(" ");
  for (const word of ["Full Chicken", "Coca-Cola", "Snowballs", "Milk", "Haagen-Dazs", "Panado", "Gaviscon"]) assert.ok(names.includes(word), word);
  assert.ok(plan.stores.every(s => s.proposalOnly));
});

test("catalogue sync cannot downgrade operational merchants, confirmed prices or other owners", () => {
  for (const r of DEMO_MERCHANT_RANGES) {
    assert.doesNotThrow(() => assertDemoCatalogueTarget(r, null, []));
    assert.throws(() => assertDemoCatalogueTarget(r, { userId: r.userId, proposalOnly: false }, []), /operational/);
    assert.throws(() => assertDemoCatalogueTarget(r, { userId: "another", proposalOnly: true }, []), /owned/);
    assert.throws(() => assertDemoCatalogueTarget(r, null, [{ vendorId: r.vendorId, priceConfirmed: true }]), /confirmed/);
    assert.throws(() => assertDemoCatalogueTarget(r, null, [{ vendorId: "another", priceConfirmed: false }]), /another merchant/);
  }
});

test("brand aliases retain flavour and sugar choices rather than substituting", () => {
  const fresh = catalogue.filter(p => p.vendorId === "vendor_freshstop_umkomaas");
  const plan = buildListPlan(readShoppingList(resolvedShoppingMessage("Get me 2L Coke Zero and vanilla Häagen-Dazs", []))!, fresh);
  assert.deepEqual(plan.missing, []);
  const names = plan.stores.flatMap(s => s.items.map(i => i.name));
  assert.ok(names.includes("Coca-Cola Zero 2L"));
  assert.ok(names.includes("Haagen-Dazs Vanilla Ice Cream 460ml"));
  const unavailable = buildListPlan(readShoppingList("Get me 2L Coke Light and strawberry Haagen Dazs")!, fresh);
  assert.equal(unavailable.missing.length, 2);
  assert.equal(unavailable.stores.length, 0);
});

test("dry run needs no credentials and application requires explicit scoped confirmation", () => {
  const env = { ...process.env }; delete env.DATABASE_URL; delete env.NOWWW_DEMO_CATALOGUE_CONFIRM;
  const run = (args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "scripts/seed-demo-catalogues.mts", ...args], { env, encoding: "utf8" });
  const dry = run([]); assert.equal(dry.status, 0, dry.stderr);
  const report = JSON.parse(dry.stdout); assert.equal(report.dryRun, true); assert.equal(report.stockRemaining, null);
  assert.deepEqual(report.stores.map((r: { products: number }) => r.products), [279, 110]);
  for (const mode of ["--apply", "--withdraw"]) { const r = run([mode]); assert.notEqual(r.status, 0); assert.match(r.stderr, /confirmation/); }
});
