import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * A link that wraps a button.
 *
 * `<Link href="/"><Button>Home</Button></Link>` renders `<a><button>`: invalid
 * HTML (interactive content inside interactive content), two tab stops for one
 * action, and a screen reader announces "link, Home, button". The pre-launch
 * sweep found it on the 404 page, the root error page, every EmptyState, the
 * customer portal's "Track live" and the General's "Map" and "Contact support".
 *
 * A link that should look like a button wears `buttonClassName()` instead.
 */

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...tsxFiles(path));
    else if (entry.endsWith(".tsx")) out.push(path);
  }
  return out;
}

const files = [
  ...tsxFiles(new URL("../app", import.meta.url).pathname),
  ...tsxFiles(new URL("../components", import.meta.url).pathname),
];

/** `<Link ...>` (or `<a ...>`) whose first child is a `<Button` or `<button`. */
const LINK_WRAPPING_BUTTON = /<(Link|a)\b[^>]*>\s*<(Button|button)\b/g;

test("no link wraps a button anywhere in the web app", () => {
  const nested: string[] = [];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(LINK_WRAPPING_BUTTON)) {
      const line = source.slice(0, match.index).split("\n").length;
      nested.push(`${file.replace(/.*\/(app|components)\//, "$1/")}:${line}`);
    }
  }
  assert.deepEqual(nested, [], `these links wrap a button:\n  ${nested.join("\n  ")}`);
});

test("buttonClassName gives a link the same classes the Button wears", async () => {
  const React = (await import("react")).default;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { Button, buttonClassName } = await import("../components/ui/button.js");
  const html = renderToStaticMarkup(React.createElement(Button, { variant: "outline", size: "sm" }, "x"));
  const rendered = html.match(/class="([^"]+)"/)?.[1];
  assert.equal(rendered, buttonClassName({ variant: "outline", size: "sm" }));
});

test("the 404 page renders plain links, not buttons inside links", async () => {
  const React = (await import("react")).default;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: NotFound } = await import("../app/not-found.js");
  const html = renderToStaticMarkup(React.createElement(NotFound));
  assert.doesNotMatch(html, /<a\b[^>]*>\s*<button/);
  for (const label of ["Home", "Agent", "Ride"]) {
    assert.match(html, new RegExp(`<a\\b[^>]*>${label}</a>`), `${label} is a link`);
  }
});

test("EmptyState actions are plain links", async () => {
  const React = (await import("react")).default;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { EmptyState } = await import("../components/ui/empty-state.js");
  const html = renderToStaticMarkup(
    React.createElement(EmptyState, {
      title: "Nothing yet",
      primaryHref: "/explore",
      primaryLabel: "Explore",
      secondaryHref: "/agent",
      secondaryLabel: "Ask Noah",
    }),
  );
  assert.doesNotMatch(html, /<button/);
  assert.match(html, /<a\b[^>]*href="\/explore"[^>]*>Explore<\/a>/);
  assert.match(html, /<a\b[^>]*href="\/agent"[^>]*>Ask Noah<\/a>/);
});
