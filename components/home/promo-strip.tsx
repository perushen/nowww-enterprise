import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { promoCards } from "@/lib/brand";

export function PromoStrip() {
  return (
    <div className="flex gap-4 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] snap-x snap-mandatory [&::-webkit-scrollbar]:hidden">
      {promoCards.map((card, i) => (
        <Link
          key={card.id}
          href={card.href}
          className={`group snap-start relative flex min-h-[168px] w-[min(84vw,320px)] shrink-0 flex-col justify-between overflow-hidden rounded-[1.75rem] border border-foreground/[0.08] bg-gradient-to-br ${card.tone} p-6 transition duration-300 hover:-translate-y-0.5 hover:border-primary/35 active:scale-[0.99]`}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-primary/10 blur-3xl transition duration-500 group-hover:bg-primary/20"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-0 transition group-hover:opacity-100"
            style={{
              background: `radial-gradient(400px circle at ${70 + i * 5}% 20%, rgb(0 255 159 / 0.12), transparent 50%)`,
            }}
          />
          <div className="relative flex items-start justify-between">
            <p className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
              {card.badge}
            </p>
            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-foreground/10 bg-background/20 text-muted transition group-hover:border-primary/30 group-hover:text-primary">
              <ArrowUpRight className="h-4 w-4" />
            </span>
          </div>
          <div className="relative">
            <p className="text-xl font-bold tracking-tight text-foreground">
              {card.title}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {card.body}
            </p>
          </div>
        </Link>
      ))}
    </div>
  );
}
