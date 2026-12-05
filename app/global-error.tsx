"use client";

/**
 * The last resort: an error in the root layout itself, where app/error.tsx
 * cannot render because the layout around it is what failed. Without this file
 * Next shows its bare default page. It replaces the root layout while active, so
 * it brings its own <html> and <body> and inline styles (the global stylesheet
 * and fonts come from the layout that failed).
 *
 * Same rules as app/error.tsx: the thrown message is never shown, the digest is
 * given as a reference, and "Try again" re-fetches with unstable_retry.
 */
export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <html lang="en-ZA">
      <head><title>NOWWW</title></head>
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f5f7f6", color: "#111" }}>
        <main id="main-content" style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "24px", textAlign: "center" }}>
          <div role="alert">
            <h1 style={{ fontSize: "28px", margin: "0 0 12px" }}>Something went wrong</h1>
            <p style={{ maxWidth: "28rem", lineHeight: 1.5, margin: 0 }}>
              NOWWW did not load. Please try again. If it keeps happening, contact support
              {error.digest ? " and quote the reference below." : "."}
            </p>
          </div>
          {error.digest && <p style={{ fontFamily: "monospace", fontSize: "12px", marginTop: "8px" }}>Reference {error.digest}</p>}
          <div style={{ display: "flex", gap: "12px", marginTop: "24px", flexWrap: "wrap", justifyContent: "center" }}>
            <button type="button" onClick={() => unstable_retry()} style={{ padding: "12px 20px", borderRadius: "999px", border: 0, background: "#0f766e", color: "#fff", fontWeight: 600, cursor: "pointer" }}>
              Try again
            </button>
            {/* A plain anchor: the router may be what failed. */}
            <a href="/support" style={{ padding: "12px 20px", borderRadius: "999px", border: "1px solid #ccc", color: "#111", textDecoration: "none", fontWeight: 600 }}>
              Contact support
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
