// Customer entry points only. Never associate arbitrary paths, auth, checkout,
// account changes, API routes or the merchant/General/Ops consoles.
// Track is a navigation hint, not an access grant; the screen remains owner-gated.
const customerPaths = new Set(["/agent", "/feed", "/offers", "/ride", "/track/*"]);

export function customerAppLinkPaths(raw: string | undefined): string[] | null {
  if (!raw) return null;
  const paths = raw.split(",").map(path => path.trim());
  if (paths.length > customerPaths.size || paths.some(path => !customerPaths.has(path))) return null;
  return [...new Set(paths)];
}
