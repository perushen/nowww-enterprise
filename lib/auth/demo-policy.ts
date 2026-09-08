/** Demo identities and payments are opt-in and local only. */
export function isLocalDemoAllowed() {
  return (
    (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") &&
    !process.env.VERCEL_ENV &&
    process.env.ENTERPRISE_DEMO === "true"
  );
}
