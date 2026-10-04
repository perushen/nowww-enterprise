import Link from "next/link";
import { Logo } from "@/components/site/logo";
import { TechBriefView } from "@/components/tech-brief/tech-brief-view";

export const metadata = {
  title: "Technical brief | nowww",
  description:
    "Temporary technical documentation, milestones, funding, and South Coast pilot plan.",
  robots: { index: false, follow: false },
};

export default function TechBriefPage() {
  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] text-foreground">
      <header className="border-b border-foreground/10">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:h-16 sm:px-6">
          <Logo height={28} href="/" />
          <div className="flex items-center gap-3 text-sm">
            <span className="rounded-full bg-amber-400/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warning">
              Temp
            </span>
            <Link
              href="/"
              className="text-muted transition hover:text-primary"
            >
              Home
            </Link>
            <Link
              href="/join"
              className="text-muted transition hover:text-primary"
            >
              Join
            </Link>
          </div>
        </div>
      </header>
      <main id="main-content" className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <TechBriefView />
      </main>
    </div>
  );
}
