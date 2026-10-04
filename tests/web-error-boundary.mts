import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";

/**
 * The root error page.
 *
 * It used to print `error.message` to the customer. From a Client Component
 * that is whatever the code threw ("Cannot read properties of undefined
 * (reading 'map')"); its fallback told a customer to "check API, auth and
 * database connectivity". It also wired "Try again" to `reset`, which in
 * Next 16 only re-renders what the client already has — a failed server render
 * fails again. `unstable_retry` re-fetches the segment.
 */

const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const { default: ErrorPage } = await import("../app/error.js");

function render(error: Error & { digest?: string }) {
  return renderToStaticMarkup(
    React.createElement(ErrorPage as never, { error, unstable_retry: () => {}, reset: () => {} }),
  );
}

test("the error page never shows the thrown message", () => {
  const html = render(new Error("Cannot read properties of undefined (reading 'map')"));
  assert.doesNotMatch(html, /Cannot read properties/);
  assert.doesNotMatch(html, /database connectivity|API, auth/);
  assert.match(html, /Something went wrong/);
  assert.match(html, /role="alert"/);
});

test("the digest is shown as a reference support can match", () => {
  const html = render(Object.assign(new Error("secret detail"), { digest: "2853921775" }));
  assert.match(html, /Reference 2853921775/);
  assert.match(html, /quote the reference below/);
  assert.doesNotMatch(html, /secret detail/);
  assert.doesNotMatch(render(new Error("x")), /quote the reference/, "no reference, no promise of one");
});

test("Try again re-fetches with unstable_retry rather than reset", () => {
  const source = readFileSync(new URL("../app/error.tsx", import.meta.url), "utf8");
  assert.match(source, /onClick=\{\(\) => unstable_retry\(\)\}/);
  assert.doesNotMatch(source, /onClick=\{reset\}/);
});

test("a not-found page exists alongside the error boundary", () => {
  assert.ok(existsSync(new URL("../app/not-found.tsx", import.meta.url)));
  assert.ok(existsSync(new URL("../app/error.tsx", import.meta.url)));
});

test("an error in the root layout gets NOWWW's own page, not Next's bare default", async () => {
  // Without app/global-error.tsx a failure in the root layout showed Next's
  // default screen. It must carry its own <html>/<body>, keep the thrown
  // message private and retry by re-fetching.
  assert.ok(existsSync(new URL("../app/global-error.tsx", import.meta.url)), "app/global-error.tsx is missing");
  const { default: GlobalError } = await import("../app/global-error.js");
  const html = renderToStaticMarkup(
    React.createElement(GlobalError as never, { error: Object.assign(new Error("db down at 10.0.0.3"), { digest: "77" }), unstable_retry: () => {} }),
  );
  assert.match(html, /^<html/);
  assert.match(html, /<body/);
  assert.match(html, /Reference 77/);
  assert.doesNotMatch(html, /db down|10\.0\.0\.3/);
  const source = readFileSync(new URL("../app/global-error.tsx", import.meta.url), "utf8");
  assert.match(source, /unstable_retry\(\)/);
});
