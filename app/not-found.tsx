import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/site/logo";

export default function NotFound() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[var(--bg)] px-6 text-center text-white">
      <Logo height={36} className="mb-10" />
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
        404
      </p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
        Page not found
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed text-zinc-500">
        That route does not exist on nowww. Try the agent or a core service.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/">
          <Button>Home</Button>
        </Link>
        <Link href="/agent">
          <Button variant="outline">Agent</Button>
        </Link>
        <Link href="/ride">
          <Button variant="ghost">Ride</Button>
        </Link>
      </div>
    </div>
  );
}
