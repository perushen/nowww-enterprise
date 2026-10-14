import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import type { DocumentChecklistItem } from "../mobile/src/api";

// Actual screen lifecycle/upload code; only React, device, auth and storage
// boundaries are synthetic. No real document, account or provider is used.
const screenPath = fileURLToPath(new URL("../mobile/app/documents.tsx", import.meta.url));
const compiled = await build({
  stdin: { contents: `export { default } from ${JSON.stringify(screenPath)};`, resolveDir: fileURLToPath(new URL("..", import.meta.url)) },
  bundle: true, write: false, platform: "node", format: "iife", globalName: "documentsScreen", jsx: "automatic", logLevel: "silent",
  plugins: [{ name: "synthetic-document-boundaries", setup(builder) {
    builder.onLoad({ filter: /\/mobile\/app\/documents\.tsx$/ }, async args => ({ loader: "tsx",
      contents: (await readFile(args.path, "utf8")).replace("  if (loading) {", "  fixture.submit = submit;\n  fixture.load = load;\n  if (loading) {"),
    }));
    builder.onResolve({ filter: /^(react|react\/jsx-runtime|react-native|expo-router|expo-image-picker)$|^\.\.\/src\/(theme|session|api)$/ }, args => ({ path: args.path, namespace: "synthetic" }));
    builder.onLoad({ filter: /.*/, namespace: "synthetic" }, args => ({ loader: "js", contents:
      args.path === "react" ? `export const useCallback=f=>f; export const useRef=current=>({current});
        export const useState=value=>{ const state={value};fixture.states.push(state);return [value,next=>{state.value=next;fixture.writes.push(next);}]; };`
      : args.path === "react/jsx-runtime" ? "export const jsx=()=>null;export const jsxs=()=>null;"
      : args.path === "react-native" ? `export const View=null,Text=null,Pressable=null,ActivityIndicator=null,ScrollView=null,RefreshControl=null;
        export const StyleSheet={create:x=>x};export const Alert={alert:()=>fixture.alerts++};`
      : args.path === "expo-router" ? "export const useFocusEffect=callback=>fixture.effects.push(callback);"
      : args.path === "expo-image-picker" ? "export const launchImageLibraryAsync=()=>fixture.pick();"
      : args.path === "../src/theme" ? "export const colors={},fonts={};"
      : args.path === "../src/session" ? `export const currentSession=()=>fixture.session();
        export const supabase={auth:{onAuthStateChange:callback=>{fixture.listeners.add(callback);return {data:{subscription:{unsubscribe:()=>fixture.listeners.delete(callback)}}};}},
          storage:{from:()=>({upload:(path,body,options)=>fixture.upload(path,body,options)})}};`
      : `export const documentChecklist=signal=>fixture.checklist(signal);
        export const documentTarget=(input,signal)=>fixture.target(input,signal);
        export const reportDocument=(input,signal)=>fixture.report(input,signal);`,
    }));
  } }],
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>(done => { resolve = done; }), resolve: (value: T) => resolve(value) };
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const item: DocumentChecklistItem = { id: "id", label: "Synthetic ID", required: true, uploaded: false, uploadedAt: null, originalName: null };
const photo = { canceled: false, assets: [{ fileName: "synthetic-id.jpg", uri: "file:///synthetic-id.jpg", mimeType: "image/jpeg" }] };
const bytes = new Uint8Array([1, 2, 3]).buffer;
type Checklist = { checklist: Array<typeof item>; outstanding: string[]; maxBytes: number };
type Target = { bucket: string; storagePath: string; maxBytes: number };
type Fixture = {
  account: string; alerts: number; writes: unknown[]; states: Array<{ value: unknown }>;
  effects: Array<() => () => void>; listeners: Set<(event: string, session: unknown) => void>;
  submits: unknown[]; uploads: Array<{ path: string; header: string; upsert: boolean; size: number }>;
  targets: Array<{ account: string; signal?: AbortSignal }>; reports: unknown[];
  submit: (entry: typeof item) => Promise<void>; load: () => Promise<void>;
  pick: () => Promise<typeof photo>; read: () => Promise<ArrayBuffer>;
  session: () => Promise<{ user: { id: string }; access_token: string }>;
  checklist: (signal?: AbortSignal) => Promise<Checklist>;
  target: (input: unknown, signal?: AbortSignal) => Promise<Target>;
  upload: (path: string, body: ArrayBuffer, options: { headers: { Authorization: string }; upsert: boolean }) => Promise<{ error: null }>;
  report: (input: unknown, signal?: AbortSignal) => Promise<void>;
};
function fixture() {
  const state: Fixture = {
    account: "synthetic-a", alerts: 0, writes: [], states: [], effects: [], listeners: new Set(),
    submits: [], uploads: [], targets: [], reports: [], submit: async () => {}, load: async () => {},
    pick: async () => photo, read: async () => bytes,
    session: async () => ({ user: { id: state.account }, access_token: `${state.account}-token` }),
    checklist: async () => ({ checklist: [item], outstanding: ["id"], maxBytes: 1024 }),
    target: async (_input, signal) => {
      state.targets.push({ account: state.account, signal });
      return { bucket: "documents", storagePath: `${state.account}/id/file.jpg`, maxBytes: 1024 };
    },
    upload: async (path, body, options) => {
      state.uploads.push({ path, size: body.byteLength, header: options.headers.Authorization, upsert: options.upsert });
      return { error: null };
    },
    report: async input => { state.reports.push(input); },
  };
  const syntheticFetch = async () => ({ arrayBuffer: () => state.read() });
  const component = new Function("fixture", "fetch", `${compiled.outputFiles[0].text}\nreturn documentsScreen.default;`)(state, syntheticFetch) as () => unknown;
  component();
  let cleanup = () => {};
  return {
    state,
    focus: async () => { cleanup = state.effects[0](); await settle(); },
    blur: () => cleanup(),
    change: (id: string) => {
      state.account = id;
      for (const listener of state.listeners) listener("SIGNED_IN", { user: { id } });
    },
  };
}

test("native document upload pins the selected account and reports only completed storage", async () => {
  const f = fixture(); await f.focus();
  try {
    await f.state.submit(item);
    assert.equal(f.state.targets.length, 1);
    assert.deepEqual(f.state.uploads, [{ path: "synthetic-a/id/file.jpg", size: 3, header: "Bearer synthetic-a-token", upsert: false }]);
    assert.equal(f.state.reports.length, 1);
    assert.equal(f.state.alerts, 1);
  } finally { f.blur(); }
});

for (const stage of ["picker", "bytes"] as const) test(`native document ${stage} cannot continue into a replacement account`, async () => {
  const f = fixture(); await f.focus();
  const waiting = deferred<void>();
  const gate = deferred<typeof photo | ArrayBuffer>();
  if (stage === "picker") f.state.pick = async () => { waiting.resolve(); return await gate.promise as typeof photo; };
  else f.state.read = async () => { waiting.resolve(); return await gate.promise as ArrayBuffer; };
  try {
    const pending = f.state.submit(item); await waiting.promise;
    f.change("synthetic-b");
    gate.resolve(stage === "picker" ? photo : bytes); await pending;
    assert.equal(f.state.targets.length, 0);
    assert.equal(f.state.uploads.length, 0);
    assert.equal(f.state.reports.length, 0);
    assert.equal(f.state.alerts, 0);
    f.state.pick = async () => photo; f.state.read = async () => bytes;
    await f.state.submit(item);
    assert.equal(f.state.uploads.length, 1, "The replacement account can start its own document action");
    assert.equal(f.state.uploads[0].header, "Bearer synthetic-b-token");
  } finally { f.blur(); }
});

test("native document bytes cannot continue after the screen blurs", async () => {
  const f = fixture(); await f.focus();
  const waiting = deferred<void>(); const gate = deferred<ArrayBuffer>();
  f.state.read = () => { waiting.resolve(); return gate.promise; };
  const pending = f.state.submit(item); await waiting.promise;
  f.blur(); const writes = f.state.writes.length;
  gate.resolve(bytes); await pending;
  assert.equal(f.state.targets.length, 0);
  assert.equal(f.state.uploads.length, 0);
  assert.equal(f.state.writes.length, writes, "A retired screen must not display stale upload completion/error state");
});

test("native document target response cannot send old bytes to a new account path", async () => {
  const f = fixture(); await f.focus();
  const waiting = deferred<void>(); const gate = deferred<Target>();
  f.state.target = async (_input, signal) => { f.state.targets.push({ account: f.state.account, signal }); waiting.resolve(); return gate.promise; };
  try {
    const pending = f.state.submit(item); await waiting.promise;
    f.change("synthetic-b");
    gate.resolve({ bucket: "documents", storagePath: "synthetic-b/id/file.jpg", maxBytes: 1024 }); await pending;
    assert.equal(f.state.targets[0].signal?.aborted, true);
    assert.equal(f.state.uploads.length, 0);
    assert.equal(f.state.reports.length, 0);
  } finally { f.blur(); }
});

test("native document storage completion cannot report or alert a replacement account", async () => {
  const f = fixture(); await f.focus();
  const waiting = deferred<void>(); const gate = deferred<{ error: null }>();
  const ordinaryUpload = f.state.upload;
  f.state.upload = async (...args) => { await ordinaryUpload(...args); waiting.resolve(); return gate.promise; };
  try {
    const pending = f.state.submit(item); await waiting.promise;
    f.change("synthetic-b"); gate.resolve({ error: null }); await pending;
    assert.equal(f.state.uploads[0].header, "Bearer synthetic-a-token");
    assert.equal(f.state.reports.length, 0);
    assert.equal(f.state.alerts, 0);
  } finally { f.blur(); }
});

test("native stale document checklist cannot replace the next account's checklist", async () => {
  const f = fixture(); const gate = deferred<Checklist>();
  const replacement = { ...item, originalName: "synthetic-b-document.jpg" };
  f.state.checklist = async () => f.state.account === "synthetic-a" ? gate.promise : { checklist: [replacement], outstanding: [], maxBytes: 1024 };
  await f.focus();
  try {
    f.change("synthetic-b"); await settle();
    gate.resolve({ checklist: [{ ...item, originalName: "synthetic-a-document.jpg" }], outstanding: [], maxBytes: 1024 }); await settle();
    assert.deepEqual(f.state.states[0].value, [replacement]);
  } finally { f.blur(); }
});

test("native document action rejects a changed session before creating an upload target", async () => {
  const f = fixture(); await f.focus();
  f.state.session = async () => ({ user: { id: "synthetic-b" }, access_token: "synthetic-b-token" });
  try {
    await f.state.submit(item);
    assert.equal(f.state.targets.length, 0);
    assert.equal(f.state.uploads.length, 0);
    assert.equal(f.state.alerts, 0);
    assert.ok(f.state.writes.includes("Your account changed. Choose the document again."));
  } finally { f.blur(); }
});
