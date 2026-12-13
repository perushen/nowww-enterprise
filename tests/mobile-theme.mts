import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { palettePixels } from "../mobile/scripts/verify-pilot-emulator.mjs";

/**
 * The app looks like nowww.co.za.
 *
 * It had its own palette -- black with a neon green -- that the website never
 * had, so the site and the app read as two products. The app's colours now come
 * from the website's tokens; this holds them there. Both files are read as
 * text, because the app's theme imports React Native, which Node cannot load.
 */

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const theme = readFileSync(new URL("../mobile/src/theme.ts", import.meta.url), "utf8");

function tokens(block: string) {
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2].toLowerCase()]));
}
const light = tokens(css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {"))));
const darkStart = css.indexOf(':root[data-theme="dark"] {');
const dark = tokens(css.slice(darkStart, css.indexOf("}", darkStart)));

function palette(name: "LIGHT" | "DARK") {
  const start = theme.indexOf(`const ${name}`);
  const block = theme.slice(start, theme.indexOf("};", start));
  return Object.fromEntries([...block.matchAll(/(\w+): "(#[0-9a-f]{6})"/gi)].map((m) => [m[1], m[2].toLowerCase()]));
}

/** App key -> website token. */
const MAP: Record<string, string> = {
  primary: "accent", primaryDark: "accent-dark", onPrimary: "on-primary",
  bg: "bg", surface: "surface", surfaceElevated: "surface-elevated",
  border: "border", borderStrong: "border-strong", text: "text", muted: "text-muted",
  danger: "danger", warning: "warning", intent: "intent", intentInput: "intent-input",
};

test("the app's colours are the website's, in light and in dark", () => {
  for (const [scheme, site, app] of [["light", light, palette("LIGHT")], ["dark", dark, palette("DARK")]] as const) {
    for (const [key, token] of Object.entries(MAP)) {
      assert.ok(site[token], `the website has no --${token} in its ${scheme} theme; the test is reading the wrong block`);
      assert.equal(app[key], site[token], `${scheme} ${key} is ${app[key]}, the website's --${token} is ${site[token]}`);
    }
  }
});

test("the Android emulator recognises the current app backgrounds", () => {
  for (const [scheme, name] of [["light", "LIGHT"], ["dark", "DARK"]] as const) {
    const pixel = Buffer.from(palette(name).bg.slice(1), "hex");
    assert.equal(palettePixels(pixel, 3, scheme), 1, scheme);
  }
});

test("no screen in the app paints its own colours over the theme", () => {
  const files = [...readdirSync(new URL("../mobile/app", import.meta.url)).map((f) => `mobile/app/${f}`), ...readdirSync(new URL("../mobile/src", import.meta.url)).map((f) => `mobile/src/${f}`)]
    .filter((f) => /\.tsx?$/.test(f) && !f.endsWith("theme.ts"));
  const offenders = files.filter((f) => /["'](#[0-9a-f]{3,8}|rgba?\()/i.test(readFileSync(new URL("../" + f, import.meta.url), "utf8")));
  assert.deepEqual(offenders, [], "a hard-coded colour bypasses the theme");
});

test("the app greets and suggests exactly as the website does", () => {
  // The app cannot import from outside mobile/, so it keeps a copy of the
  // site's time-of-day greeting and suggestions. Edit lib/context.ts and copy it.
  assert.equal(
    readFileSync(new URL("../mobile/src/context.ts", import.meta.url), "utf8"),
    readFileSync(new URL("../lib/context.ts", import.meta.url), "utf8"),
  );
});

test("Noah welcomes in the app with the website's words, at every hour", async () => {
  const site = await import("../lib/noah-welcome");
  const app = await import("../mobile/src/noah-welcome");
  assert.equal(app.HELP_NOW, site.HELP_NOW);
  // Every hour of an ordinary day and of a public holiday, in Johannesburg.
  for (const day of ["2026-10-07", "2026-12-25"]) {
    for (let hour = 0; hour < 24; hour++) {
      const when = new Date(`${day}T${String(hour).padStart(2, "0")}:30:00+02:00`);
      assert.deepEqual(app.noahWelcome(when), site.noahWelcome(when), `${day} ${hour}:30`);
    }
  }
});
