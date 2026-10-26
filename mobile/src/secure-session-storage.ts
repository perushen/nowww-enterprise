/**
 * Chunked Supabase session storage for Android and iOS SecureStore.
 *
 * Backwards compatible with the existing `${key}.0`, `${key}.1` format.
 * SecureStore has a per-value size limit; split by code units rather than a
 * regexp ('.' silently skips line terminators). Never log session contents.
 *
 * This is intentionally a pure adapter so regressions can be checked without
 * a native keystore. AuthN and token revocation stay server-side.
 */
export const SESSION_CHUNK_CHARS = 1_800;
export const MAX_SESSION_CHUNKS = 64;

export type SessionSecureStore = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

export function createSecureSessionStorage(backend: SessionSecureStore) {
  const partKey = (key: string, index: number) => `${key}.${index}`;

  return {
    async getItem(key: string): Promise<string | null> {
      try {
        const chunks: string[] = [];
        for (let i = 0; i < MAX_SESSION_CHUNKS; i++) {
          const part = await backend.getItemAsync(partKey(key, i));
          if (part === null) return chunks.length ? chunks.join("") : null;
          chunks.push(part);
        }
        // Never return a silently truncated credential after reaching the cap.
        if (await backend.getItemAsync(partKey(key, MAX_SESSION_CHUNKS)) !== null) return null;
        return chunks.join("");
      } catch {
        return null;
      }
    },
    async setItem(key: string, value: string): Promise<void> {
      if (value.length > MAX_SESSION_CHUNKS * SESSION_CHUNK_CHARS) {
        throw new Error("Secure session exceeds the supported storage size");
      }
      // Never split a UTF-16 surrogate pair across native SecureStore calls:
      // native UTF-8 bridges may replace an unpaired surrogate with U+FFFD.
      const chunks: string[] = [];
      for (let start = 0; start < value.length;) {
        let end = Math.min(start + SESSION_CHUNK_CHARS, value.length);
        if (end < value.length) {
          const last = value.charCodeAt(end - 1);
          const next = value.charCodeAt(end);
          if (last >= 0xD800 && last <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) end--;
        }
        chunks.push(value.slice(start, end));
        if (chunks.length > MAX_SESSION_CHUNKS) {
          throw new Error("Secure session exceeds the supported storage size");
        }
        start = end;
      }
      const count = chunks.length;
      for (let i = 0; i < count; i++) {
        await backend.setItemAsync(partKey(key, i), chunks[i]);
      }
      // A token refresh can shrink by more than four chunks. Delete every
      // contiguous stale part, not only a fixed-size suffix.
      for (let i = count; i < MAX_SESSION_CHUNKS; i++) {
        const next = partKey(key, i);
        if (await backend.getItemAsync(next) === null) break;
        await backend.deleteItemAsync(next);
      }
    },
    async removeItem(key: string): Promise<void> {
      // Signing out also clears orphaned chunks left by an interrupted write.
      // Clearing the supported keyspace is cheap compared with retaining a
      // previous account's authentication material on a shared work phone.
      for (let start = 0; start < MAX_SESSION_CHUNKS; start += 8) {
        await Promise.all(Array.from({ length: Math.min(8, MAX_SESSION_CHUNKS - start) },
          (_, i) => backend.deleteItemAsync(partKey(key, start + i))));
      }
    },
  };
}
