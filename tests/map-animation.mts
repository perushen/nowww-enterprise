import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/**
 * How the map moves.
 *
 * The component itself needs WebGL and a Mapbox token to construct anything at
 * all, so the decisions it applies live in lib/map-animation.ts and are checked
 * here. The last test is a tripwire over the component source, for the one
 * property that is a dependency array rather than a function.
 */
const a = await import("../lib/map-animation.js");

test("easing starts at nothing, ends at everything, and never goes backwards", () => {
  assert.equal(a.ease(0), 0);
  assert.equal(a.ease(1), 1);
  // Out-of-range input is clamped rather than extrapolated: a frame that arrives
  // late must not throw the pin past its destination.
  assert.equal(a.ease(-0.5), 0);
  assert.equal(a.ease(2), 1);
  let previous = -1;
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const value = a.ease(t);
    assert.ok(value >= previous, `eased backwards at t=${t}`);
    previous = value;
  }
  // Ease-OUT: more than half the distance is covered in the first half.
  assert.ok(a.ease(0.5) > 0.5, `ease(0.5) was ${a.ease(0.5)}`);
});

test("a pin interpolates between the two positions and stops at the second", () => {
  const from: [number, number] = [28.0, -26.2];
  const to: [number, number] = [28.1, -26.1];
  assert.deepEqual(a.interpolate(from, to, 0), from);
  assert.deepEqual(a.interpolate(from, to, 1), to);
  const mid = a.interpolate(from, to, 0.5);
  assert.ok(Math.abs(mid[0] - 28.05) < 1e-9 && Math.abs(mid[1] - -26.15) < 1e-9, `mid was ${mid}`);
});

test("two fixes at the same spot are not animated between", () => {
  assert.equal(a.sameSpot([28, -26], [28, -26]), true);
  assert.equal(a.sameSpot([28, -26], [28.00000001, -26]), true);
  assert.equal(a.sameSpot([28, -26], [28.001, -26]), false);
});

test("nothing on the map means the camera is left alone", () => {
  assert.deepEqual(a.cameraFor({ pins: [], coords: [], currentZoom: 4, still: false }), { kind: "none" });
});

test("one pin is approached, and the zoom only ever goes closer", () => {
  const near = a.cameraFor({ pins: [[28.04, -26.2]], coords: [], currentZoom: 4, still: false });
  assert.equal(near.kind, "approach");
  assert.deepEqual(near.kind === "approach" && near.center, [28.04, -26.2]);
  assert.equal(near.kind === "approach" && near.zoom, a.CLOSE_ZOOM);

  // Already closer than CLOSE_ZOOM: pulling back out is the map fighting the
  // person who zoomed in, so the zoom is kept.
  const kept = a.cameraFor({ pins: [[28.04, -26.2]], coords: [], currentZoom: 16, still: false });
  assert.equal(kept.kind === "approach" && kept.zoom, 16);
});

test("a journey is framed, route included", () => {
  const camera = a.cameraFor({
    pins: [[28.04, -26.2], [28.2, -25.7]],
    coords: [[28.04, -26.2], [28.1, -26.0], [28.2, -25.7]],
    currentZoom: 12,
    still: false,
  });
  assert.equal(camera.kind, "frame");
  if (camera.kind !== "frame") return;
  assert.equal(camera.points.length, 5, "both pins and every route point must be inside the frame");
  assert.equal(camera.maxZoom, 14);
  assert.equal(camera.padding, 55);
});

test("a compact map is framed more tightly", () => {
  const camera = a.cameraFor({ pins: [[28, -26], [29, -25]], coords: [], currentZoom: 8, compact: true, still: false });
  assert.equal(camera.kind === "frame" && camera.padding, 30);
});

test("a single pin with a route is still treated as a journey", () => {
  // Destination cleared while a quoted route is on screen: framing the route is
  // right, approaching the one remaining pin would hide most of it.
  const camera = a.cameraFor({ pins: [[28, -26]], coords: [[28, -26], [29, -25]], currentZoom: 8, still: false });
  assert.equal(camera.kind, "frame");
});

test("asking for less motion removes the animation, not the movement", () => {
  // The camera must still arrive; it just does it in no time.
  const framed = a.cameraFor({ pins: [[28, -26], [29, -25]], coords: [], currentZoom: 8, still: true });
  assert.equal(framed.kind, "frame");
  assert.equal(framed.kind === "frame" && framed.duration, 0);

  const approached = a.cameraFor({ pins: [[28, -26]], coords: [], currentZoom: 8, still: true });
  assert.equal(approached.kind === "approach" && approached.duration, 0);

  // And with motion allowed, it is actually animated.
  const moving = a.cameraFor({ pins: [[28, -26], [29, -25]], coords: [], currentZoom: 8, still: false });
  assert.equal(moving.kind === "frame" && moving.duration, a.CAMERA_MS);
  assert.ok(a.CAMERA_MS > 0);
});

/**
 * A tripwire, in the spirit of tests/rate-limit-adoption.mts.
 *
 * The map used to be created in an effect that depended on the pickup and
 * destination coordinates and the route, with `map.remove()` in its cleanup. So
 * choosing an address destroyed the map and built another one, refetching every
 * tile -- three times over before a person saw a fare. Nothing about that is
 * visible to the type checker or to any assertion about output, so it is checked
 * by reading the source.
 */
test("the map is created once, not rebuilt whenever an address changes", () => {
  const source = readFileSync(new URL("../components/map/live-map.tsx", import.meta.url), "utf8");
  // Comments describe the behaviour that was removed, including the literal
  // `duration: 0` this checks for, so the tripwire reads code only. Found the
  // hard way: the first version of this test failed on its own explanation.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");

  const marker = "  }, [token, compact]);";
  assert.ok(
    source.includes(marker),
    "the create-once effect's dependency array has changed; it must not depend on coordinates, the route, the theme or the booking",
  );

  // Exactly one construction site.
  assert.equal((code.match(/new mapboxgl\.Map\(/g) || []).length, 1);

  // The camera is never told to arrive instantly at the call site: the duration
  // comes from cameraFor, which is where the reduced-motion decision is made.
  assert.ok(!/duration:\s*0/.test(code), "a hard-coded duration: 0 is back in the component");
  assert.equal((code.match(/duration: camera\.duration/g) || []).length, 2, "both camera moves must take their duration from cameraFor");
});
