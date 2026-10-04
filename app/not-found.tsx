import Link from "next/link";
import { buttonClassName } from "@/components/ui/button";
import { Logo } from "@/components/site/logo";

export default function NotFound() {
  return (
    <main id="main-content" className="flex min-h-[100dvh] flex-col items-center justify-center bg-[var(--bg)] px-6 text-center text-foreground">
      <Logo height={36} className="mb-10" />
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
        404
      </p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
        Page not found
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted">
        That route does not exist on nowww. Try Noah or a core service.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/" className={buttonClassName()}>
          Home
        </Link>
        <Link href="/agent" className={buttonClassName({ variant: "outline" })}>
          Agent
        </Link>
        <Link href="/ride" className={buttonClassName({ variant: "ghost" })}>
          Ride
        </Link>
      </div>
    </main>
  );
}
