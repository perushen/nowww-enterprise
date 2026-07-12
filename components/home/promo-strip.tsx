import Link from "next/link";
import { promoCards } from "@/lib/brand";

export function PromoStrip() {
  return (
    <div className="flex gap-3 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] snap-x snap-mandatory [&::-webkit-scrollbar]:hidden">
      {promoCards.map((card) => (
        <Link
          key={card.id}
          href={card.href}
          className={`snap-start relative min-h-[148px] w-[min(86vw,300px)] shrink-0 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br ${card.tone} p-5 transition hover:border-primary/30 active:scale-[0.99]`}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute -right-8 -bottom-10 h-32 w-32 rounded-full bg-primary/15 blur-2xl"
          />
          <p className="relative text-xs font-semibold uppercase tracking-wider text-primary">
            {card.badge}
          </p>
          <p className="relative mt-3 text-lg font-bold tracking-tight text-white">
            {card.title}
          </p>
          <p className="relative mt-2 text-sm leading-relaxed text-zinc-400">
            {card.body}
          </p>
        </Link>
      ))}
    </div>
  );
}
