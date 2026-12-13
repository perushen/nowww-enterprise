import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * What the ride option cards are allowed to say.
 *
 * The screen these replaced was going to show "4 min away" and "R48–R55" on
 * every card. Neither number exists: the interim tariff is
 * max(minimum, base + road kilometres) with no time component and no surge, so a
 * fare is exact rather than a band, and a pickup ETA needs a route from a
 * specific General who has not been assigned yet. lib/ride/pricing.ts produces
 * both anyway -- etaPickupMin from a hardcoded base of four minutes plus a
 * per-tier offset, and fareLow/fareHigh as the total ±7% -- which is why its
 * endpoint is marked bookable:false. On a card those are invented numbers
 * presented as measurements, so the last test here keeps them out of the UI.
 */
const { RideOptions } = await import("../components/ride/ride-options.js");
const { RIDE_PRODUCTS } = await import("../lib/ride/products.js");
const { formatZar } = await import("../lib/utils.js");

/**
 * Icon path data is full of negative coordinates ("...3-1..."), which reads as a
 * price range to any regex looking for one. So the text assertions run over the
 * markup with the icons removed.
 */
const words = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, " ");

const render = (props: {
  selected: string;
  prices?: Record<string, number> | null;
  quotedId?: string | null;
  disabled?: boolean;
}) => renderToStaticMarkup(React.createElement(RideOptions, { onSelect: () => {}, ...props }));

/** Every tier priced, as one quote now returns. */
const ALL = { go: 16780, comfort: 22300, xl: 28220 };

test("every configured tier is offered, and only those", () => {
  const html = render({ selected: "go", prices: { ...ALL, black: 40580, moto: 11460 } });
  assert.deepEqual(RIDE_PRODUCTS.map(product => product.id), ["go", "comfort", "xl"]);
  assert.doesNotMatch(html, /nowww (?:Black|Moto)/);
  assert.equal((html.match(/<button/g) || []).length, RIDE_PRODUCTS.length);
  for (const product of RIDE_PRODUCTS) {
    assert.ok(html.includes(product.name), `${product.name} was not offered`);
    assert.ok(html.includes(product.description), `${product.description} is missing`);
  }
});

test("the chosen tier is the pressed one", () => {
  const html = render({ selected: "xl" });
  assert.equal((html.match(/aria-pressed="true"/g) || []).length, 1);
  // The pressed button is the XL one, not merely some button.
  const pressed = html.split("<button").find((chunk) => chunk.includes('aria-pressed="true"'));
  assert.ok(pressed?.includes("nowww XL"), "the pressed card is not the selected tier");
});

test("one quote prices every card, so nothing is left blank", () => {
  // All three fares come from one measured route, not three billed calls.
  const html = render({ selected: "comfort", prices: ALL, quotedId: "comfort" });
  assert.equal((html.match(/ride-option-fare/g) || []).length, RIDE_PRODUCTS.length);
  for (const [id, cents] of Object.entries(ALL)) {
    const name = RIDE_PRODUCTS.find((p) => p.id === id)!.name;
    const card = html.split("<button").find((chunk) => chunk.includes(name));
    assert.ok(card?.includes(formatZar(cents / 100)), `${name} is missing its fare`);
  }
});

test("only the tier a signed quote exists for is called a confirmed fare", () => {
  // The others are real fares off the same route, but not payable until quoted,
  // and the screen must not imply otherwise.
  const html = render({ selected: "go", prices: ALL, quotedId: "go" });
  assert.equal((html.match(/confirmed fare/g) || []).length, 1);
  const confirmed = html.split("<button").find((chunk) => chunk.includes("confirmed fare"));
  assert.ok(confirmed?.includes("nowww Go"), "the confirmed marker is on the wrong tier");

  // Selecting a tier does not make it confirmed: quotedId does, and only that.
  const switched = render({ selected: "comfort", prices: ALL, quotedId: "go" });
  const marked = switched.split("<button").find((chunk) => chunk.includes("confirmed fare"));
  assert.ok(marked?.includes("nowww Go"), "switching tier moved the confirmed marker");
  assert.equal((switched.match(/aria-pressed="true"/g) || []).length, 1);
});

test("before anything is quoted, no card shows a price", () => {
  for (const prices of [null, undefined, {}]) {
    const html = render({ selected: "go", prices });
    assert.equal((html.match(/ride-option-fare/g) || []).length, 0, `a price appeared for ${JSON.stringify(prices)}`);
    assert.ok(!/R\s?\d/.test(words(html)), "a currency amount was rendered with nothing priced");
  }
});

test("a tier that could not be priced shows nothing, not a zero", () => {
  // fareOptions leaves out a tier it cannot price. A card must not fill that gap
  // with R 0,00, which would read as a free ride.
  const html = render({ selected: "go", prices: { go: 16780 }, quotedId: "go" });
  assert.equal((html.match(/ride-option-fare/g) || []).length, 1);
  assert.ok(!/R\s?0,00/.test(words(html)), "an unpriced tier was shown as zero");
});

test("no card ever claims a pickup ETA or a price range", () => {
  const html = render({ selected: "comfort", prices: ALL, quotedId: "comfort" });
  const text = words(html);
  assert.ok(!/min away/i.test(text), "a pickup ETA is on the card and no General has been assigned");
  assert.ok(!/R\s?[\d.,]+\s*[–-]\s*R?\s?[\d.,]+/.test(text), "a fare range is on the card and the tariff has no variance");
  assert.ok(!/surge/i.test(text));
  // Capacity is real config and may be shown.
  assert.ok(html.includes("ride-option-seats"));
});

test("a busy form cannot have its tier changed underneath it", () => {
  assert.ok(render({ selected: "go", disabled: true }).includes("disabled"));
  assert.ok(!render({ selected: "go" }).includes("disabled"));
});

/**
 * A tripwire. The fabricated fields still exist in lib/ride/pricing.ts, behind
 * an endpoint that declares itself unbookable, and nothing stops a later change
 * from putting them on screen. This fails if one does.
 */
test("the invented pricing fields never reach a component", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry)) files.push(path);
    }
  };
  walk(new URL("../components", import.meta.url).pathname);

  const offenders: string[] = [];
  for (const file of files) {
    const source = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");
    for (const field of ["etaPickupMin", "fareLow", "fareHigh", "surgeMultiplier", "quoteAllProducts"]) {
      if (source.includes(field)) offenders.push(`${file.replace(/.*\/components\//, "components/")}: ${field}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "these are planning estimates with no measurement behind them and must not be displayed:\n  " + offenders.join("\n  "),
  );
});
