import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";

/**
 * When the pickup field is allowed to fill itself in.
 *
 * Run in a sandbox with stubbed hooks, in the manner of tests/map-fallback.mts,
 * because the behaviour worth checking is a sequence of refusals and none of it
 * is visible in rendered output.
 *
 * The refusals are the feature. Reading the device without being asked is only
 * acceptable while it cannot surprise anyone: no browser dialog on a first
 * visit, and never on top of an address that is already there.
 */
const compiled = ts.transpileModule(readFileSync("components/map/address-search.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;

type Run = {
  located: number;
  queried: number;
  changed: string[];
  selected: Array<{ address: string; lat: number; lng: number }>;
  input: { value: string; matches: () => boolean };
  runEffects: () => void;
};

function mount(
  props: Record<string, unknown>,
  permission: "granted" | "prompt" | "denied" | "throws",
): Run {
  const effects: Array<() => unknown> = [];
  const input = { value: String(props.value ?? ""), matches: () => false };
  const run: Run = { input, located: 0, queried: 0, changed: [], selected: [], runEffects: () => effects.forEach((e) => e()) };

  const output = { exports: {} as { AddressSearch: (props: object) => void } };
  const sandbox = {
    module: output,
    exports: output.exports,
    setTimeout: (fn: () => void) => { void fn; return 1; },
    clearTimeout: () => {},
    AbortController: class { signal = { aborted: false }; abort() {} },
    navigator: {
      permissions: {
        query: async () => {
          run.queried++;
          if (permission === "throws") throw new Error("not implemented");
          return { state: permission };
        },
      },
    },
    require: (name: string) => {
      if (name === "react") return {
        useId: () => "field",
        useRef: (initial: unknown) => ({ current: initial }),
        useState: (initial: unknown) => [initial, () => {}],
        useEffect: (fn: () => unknown) => effects.push(fn),
      };
      if (name === "react/jsx-runtime") {
        // Attach the input ref before flushing effects, as a DOM mount does.
        const render = (tag: unknown, attributes: { ref?: { current: unknown } }) => {
          if (tag === "input" && attributes.ref) attributes.ref.current = input;
          return null;
        };
        return { jsx: render, jsxs: render, Fragment: null };
      }
      if (name === "lucide-react") return { Crosshair: () => null };
      if (name.includes("geolocate")) return {
        COARSE_FIX_METRES: 200,
        LocateError: class extends Error {},
        locateMessage: () => "message",
        locateDevice: async () => { run.located++; return { lat: -26.2041, lng: 28.0473, accuracy: 12, address: "10 Main Road, Johannesburg" }; },
      };
      if (name.includes("mapbox")) return { getMapboxToken: () => "pk.test", isMapboxConfigured: () => true };
      return {};
    },
  };

  vm.runInNewContext(compiled, sandbox);
  output.exports.AddressSearch({
    label: "Pickup",
    value: "",
    onChange: (v: string) => run.changed.push(v),
    onSelect: (p: { address: string; lat: number; lng: number }) => run.selected.push(p),
    ...props,
  });
  return run;
}

/** The effect starts an async chain, so the assertions wait for it to settle. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("permission already granted fills the field in, and does not lock it", async () => {
  const run = mount({ autoLocate: true }, "granted");
  run.runEffects();
  await settle();
  assert.equal(run.located, 1, "the device was not read although permission was held");
  assert.deepEqual(run.changed, ["10 Main Road, Johannesburg"]);
  assert.equal(run.selected.length, 1, "the coordinates were not handed to the form");
  // Compared field by field: the object is created inside the vm realm, so its
  // prototype is not the one deepEqual would insist on.
  assert.equal(run.selected[0].address, "10 Main Road, Johannesburg");
  assert.equal(run.selected[0].lat, -26.2041);
  assert.equal(run.selected[0].lng, 28.0473);
});

test("a first visit is never met with a browser dialog", async () => {
  // The whole reason for the Permissions check. Calling getCurrentPosition here
  // would raise the browser's own prompt before anyone had asked for anything.
  const run = mount({ autoLocate: true }, "prompt");
  run.runEffects();
  await settle();
  assert.equal(run.queried, 1, "permission was not checked first");
  assert.equal(run.located, 0, "the device was read on a first visit");
  assert.deepEqual(run.changed, []);
});

test("a refusal is respected rather than retried", async () => {
  const run = mount({ autoLocate: true }, "denied");
  run.runEffects();
  await settle();
  assert.equal(run.located, 0);
});

test("a browser without the Permissions API is left to the press", async () => {
  // Safari does not implement Permissions for geolocation. It must degrade to
  // the button, not to an unguarded read.
  const run = mount({ autoLocate: true }, "throws");
  run.runEffects();
  await settle();
  assert.equal(run.located, 0);
});

test("an address already in the field is never overwritten", async () => {
  // The saved-route case: the ride form restores a draft, and the device answer
  // arriving afterwards must not replace it.
  const run = mount({ autoLocate: true, value: "27 Loop Street, Cape Town" }, "granted");
  run.runEffects();
  await settle();
  assert.equal(run.located, 0, "a restored draft was overwritten by the device");
  assert.deepEqual(run.changed, []);
});

test("nothing happens at all unless the caller asks for it", async () => {
  const off = mount({}, "granted");
  off.runEffects();
  await settle();
  assert.equal(off.queried, 0, "permission was checked on a field that never opted in");
  assert.equal(off.located, 0);

  // And a field where standing here is not the answer -- a ride destination --
  // cannot auto-locate even if a caller passes both.
  const destination = mount({ autoLocate: true, allowCurrentLocation: false }, "granted");
  destination.runEffects();
  await settle();
  assert.equal(destination.located, 0);
});

test("it is tried once, however often the effect re-runs", async () => {
  const run = mount({ autoLocate: true }, "granted");
  run.runEffects();
  run.runEffects();
  run.runEffects();
  await settle();
  assert.equal(run.located, 1, `the device was read ${run.located} times`);
  assert.equal(run.queried, 1);
});

test("an address restored while permission is pending wins over automatic GPS", async () => {
  const run = mount({ autoLocate: true }, "granted");
  run.runEffects();
  run.input.value = "Restored pickup";
  await settle();
  assert.equal(run.queried, 1);
  assert.equal(run.located, 0);
  assert.deepEqual(run.changed, []);
});
