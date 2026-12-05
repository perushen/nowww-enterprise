export function safeNext(value: unknown, fallback = "/") {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\x00-\x1f]/.test(value)) return fallback;
  try { const url = new URL(value, "https://nowww.invalid"); return url.origin === "https://nowww.invalid" ? url.pathname + url.search + url.hash : fallback; } catch { return fallback; }
}
export function validPhone(value: unknown): value is string {
  return typeof value === "string" && /^\+[1-9]\d{7,14}$/.test(value);
}
export function profileComplete(user: {name: string; phone: string; address?: unknown}) {
  const address = user.address as {profileCompletedAt?: string} | null;
  return !!user.name.trim() && validPhone(user.phone) && !!address?.profileCompletedAt;
}

export function validSouthAfricanPhone(value: unknown): value is string { return typeof value === "string" && /^\+27[1-9]\d{8}$/.test(value); }
