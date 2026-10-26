import assert from "node:assert/strict";
import test from "node:test";
import {
  createSecureSessionStorage, MAX_SESSION_CHUNKS, SESSION_CHUNK_CHARS,
  type SessionSecureStore,
} from "../mobile/src/secure-session-storage";

function fixture() {
  const stored = new Map<string, string>();
  const backend: SessionSecureStore = {
    async getItemAsync(key) { return stored.get(key) ?? null; },
    async setItemAsync(key, value) { stored.set(key, value); },
    async deleteItemAsync(key) { stored.delete(key); },
  };
  return { stored, storage: createSecureSessionStorage(backend) };
}

test("native secure sessions preserve long credentials and line terminators", async () => {
  const { storage } = fixture();
  const original = "session\nwith\rnewlines\u2028and unicode 🚗".repeat(750);
  await storage.setItem("sb-auth-token", original);
  assert.equal(await storage.getItem("sb-auth-token"), original);
});

test("native token refresh deletes every stale tail after a large session shrinks", async () => {
  const { stored, storage } = fixture();
  const key = "sb-auth-token";
  await storage.setItem(key, "a".repeat(SESSION_CHUNK_CHARS * 20));
  assert.ok(stored.has(`${key}.19`));
  await storage.setItem(key, "short");
  assert.equal(await storage.getItem(key), "short");
  assert.deepEqual([...stored.keys()], [`${key}.0`]);
});

test("native sign-out clears all supported chunks, including orphaned data", async () => {
  const { stored, storage } = fixture();
  const key = "sb-auth-token";
  stored.set(`${key}.0`, "active");
  stored.set(`${key}.28`, "orphan from interrupted session write");
  stored.set(`${key}.63`, "legacy credentials must not survive sign-out");
  await storage.removeItem(key);
  assert.equal(await storage.getItem(key), null);
  assert.equal([...stored.keys()].length, 0);
});

test("native session storage rejects oversize credentials instead of silently dropping data", async () => {
  const { storage, stored } = fixture();
  await assert.rejects(
    storage.setItem("auth", "x".repeat(MAX_SESSION_CHUNKS * SESSION_CHUNK_CHARS + 1)),
    /exceeds the supported storage size/,
  );
  assert.equal(stored.size, 0);
});

test("native storage fails closed on a session with more chunks than the supported cap", async () => {
  const { storage, stored } = fixture();
  for (let i = 0; i <= MAX_SESSION_CHUNKS; i++) stored.set(`auth.${i}`, "x");
  assert.equal(await storage.getItem("auth"), null, "Must not return truncated auth JSON");
});

test("native secure-store chunks never split an emoji between platform calls", async () => {
  const stored = new Map<string, string>();
  const backend: SessionSecureStore = {
    async getItemAsync(key) { return stored.get(key) ?? null; },
    async setItemAsync(key, value) {
      assert.doesNotMatch(value, /[\\uD800-\\uDBFF]$/, "Unpaired high surrogate at chunk boundary");
      assert.doesNotMatch(value, /^[\\uDC00-\\uDFFF]/, "Unpaired low surrogate at chunk boundary");
      stored.set(key, value);
    },
    async deleteItemAsync(key) { stored.delete(key); },
  };
  const storage = createSecureSessionStorage(backend);
  const session = "a".repeat(SESSION_CHUNK_CHARS - 1) + "🚗" + "b".repeat(SESSION_CHUNK_CHARS);
  await storage.setItem("auth", session);
  assert.equal(await storage.getItem("auth"), session);
});
