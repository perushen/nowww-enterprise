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

const render = (props: { selected: string; price?: number | null; disabled?: boolean }) =>
  renderToStaticMarkup(React.createElement(RideOptions, { onSelect: () => {}, ...props }));

test("every configured tier is offered, and only those", () => {
  const html = render({ selected: "go" });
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

test("a fare appears on exactly one card: the one it was quoted for", () => {
  // The way this screen could mislead about money is a price sitting next to a
  // tier it was not priced for.
  const html = render({ selected: "comfort", price: 15200 });
  assert.equal((html.match(/ride-option-fare/g) || []).length, 1);
  // formatZar puts a non-breaking space after the R, so the expected string
  // comes from formatZar rather than being typed out with a plain one.
  assert.ok(html.includes(formatZar(152)), `the quoted fare was not shown: expected ${JSON.stringify(formatZar(152))}`);
  const priced = html.split("<button").find((chunk) => chunk.includes("ride-option-fare"));
  assert.ok(priced?.includes("nowww Comfort"), "the fare is against the wrong tier");
});

test("before anything is quoted, no card shows a price", () => {
  for (const price of [null, undefined]) {
    const html = render({ selected: "go", price });
    assert.equal((html.match(/ride-option-fare/g) || []).length, 0, `a price appeared for ${String(price)}`);
    assert.ok(!/R\s?\d/.test(words(html)), "a currency amount was rendered with nothing priced");
  }
});

test("no card ever claims a pickup ETA or a price range", () => {
  const html = render({ selected: "comfort", price: 15200 });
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
