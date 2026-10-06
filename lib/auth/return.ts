import { safeNext } from "./profile-validation";

export type EmailReturn =
  | { kind: "hash"; tokenHash: string; type: "email" | "signup" | "magiclink"; next: string | null }
  | { kind: "session"; accessToken: string; refreshToken: string; next: string | null }
  | { kind: "error"; reason: "expired" | "auth" };

/** Bearer material is kept in memory, never copied into query strings or storage. */
export function emailReturn(search: string, hash: string): EmailReturn {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ""));
  const next = query.has("next") ? safeNext(query.get("next")) : null;
  if (query.has("error") || fragment.has("error")) {
    return { kind: "error", reason: (query.get("error_code") || fragment.get("error_code")) === "otp_expired" ? "expired" : "auth" };
  }
  const tokenHash = query.get("token_hash");
  const type = query.get("type");
  const accessToken = fragment.get("access_token");
  const refreshToken = fragment.get("refresh_token");
  if (query.has("code") || (tokenHash && (accessToken || refreshToken))) return { kind: "error", reason: "auth" };
  if (tokenHash && tokenHash.length <= 512 && (type === "email" || type === "signup" || type === "magiclink")) {
    return { kind: "hash", tokenHash, type, next };
  }
  if (accessToken && accessToken.length <= 16_384 && refreshToken && refreshToken.length <= 4_096 &&
    ["email", "signup", "magiclink"].includes(fragment.get("type") || "") && fragment.get("token_type") === "bearer") {
    return { kind: "session", accessToken, refreshToken, next };
  }
  return { kind: "error", reason: "auth" };
}

export function emailRedirectTo(origin: string, next: unknown) {
  const url = new URL("/api/auth/callback", origin);
  url.searchParams.set("via", "email");
  if (next !== null && next !== undefined) url.searchParams.set("next", safeNext(next));
  return url.href;
}
