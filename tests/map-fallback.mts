import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const compiled = ts.transpileModule(readFileSync('components/map/live-map.tsx', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
for (const supported of [false, true]) test(`map failure stays within component (supported=${supported})`, () => {
  const effects: Array<() => unknown> = [];
  const state: unknown[] = [];
  const output = { exports: {} as { LiveMap: (props: object) => void } };
  const sandbox = { module: output, exports: output.exports, setTimeout: (fn: () => void) => { fn(); return 1; }, clearTimeout: () => {}, require: (name: string) => {
    if (name === 'react') return { useRef: () => ({ current: {} }), useState: () => ['', (value: unknown) => state.push(value)], useEffect: (fn: () => unknown) => effects.push(fn) };
    if (name === 'react/jsx-runtime') return { jsx: () => null, jsxs: () => null };
    if (name === 'mapbox-gl') return { supported: () => supported, Map: class { constructor() { throw new Error('Failed to initialize WebGL'); } } };
    if (name.includes('theme-provider')) return { useTheme: () => ({ resolved: 'light' }) };
    if (name === '@/lib/mapbox') return { getMapboxToken: () => 'pk.test' };
    return {};
  } };
  vm.runInNewContext(compiled, sandbox);
  output.exports.LiveMap({});
  assert.doesNotThrow(() => effects.forEach(effect => effect()));
  assert.ok(state.includes(true), 'fallback should activate');
});
