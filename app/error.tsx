"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button, buttonClassName } from "@/components/ui/button";
import { Logo } from "@/components/site/logo";

/**
 * What a customer sees when a page fails.
 *
 * The error's own message is not shown: from a Client Component it is whatever
 * the code threw ("Cannot read properties of undefined…"), and from a Server
 * Component Next replaces it with a generic sentence. Neither helps the person
 * on the page. The digest is kept, because support can match it to the logs.
 *
 * "Try again" uses `unstable_retry`, which re-fetches the segment; `reset` only
 * re-renders what is already on the client, so a failed server render would
 * fail again the same way.
 */
export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error("[app/error]", error);
  }, [error]);

  return (
    <main id="main-content" className="flex min-h-[100dvh] flex-col items-center justify-center bg-[var(--bg)] px-6 text-center text-foreground">
      <Logo height={36} className="mb-10" />
      <div role="alert">
        <h1 className="text-3xl font-bold tracking-tight">Something went wrong</h1>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">
          This page did not load. Please try again. If it keeps happening, contact support
          {error.digest ? " and quote the reference below." : "."}
        </p>
      </div>
      {error.digest && (
        <p className="mt-2 font-mono text-[11px] text-muted">
          Reference {error.digest}
        </p>
      )}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button onClick={() => unstable_retry()}>Try again</Button>
        <Link href="/" className={buttonClassName({ variant: "outline" })}>
          Go home
        </Link>
        <Link href="/support" className={buttonClassName({ variant: "ghost" })}>
          Contact support
        </Link>
      </div>
    </main>
  );
}
