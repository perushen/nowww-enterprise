"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/site/logo";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app/error]", error);
  }, [error]);

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[var(--bg)] px-6 text-center text-white">
      <Logo height={36} className="mb-10" />
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
        System
      </p>
      <h1 className="text-3xl font-bold tracking-tight">Something went wrong</h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-zinc-500">
        {error.message ||
          "Please try again. If it keeps happening, check API, auth and database connectivity."}
      </p>
      {error.digest && (
        <p className="mt-2 font-mono text-[11px] text-zinc-600">
          ref {error.digest}
        </p>
      )}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button onClick={reset}>Try again</Button>
        <Link href="/">
          <Button variant="outline">Go home</Button>
        </Link>
        <Link href="/agent">
          <Button variant="ghost">Talk to agent</Button>
        </Link>
      </div>
    </div>
  );
}
