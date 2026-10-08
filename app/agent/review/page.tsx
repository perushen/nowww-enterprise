import Link from "next/link";
import { AppShell } from "@/components/site/app-shell";
import { CommerceBasket } from "@/components/agent/commerce-basket";
import { commerceSelection } from "@/lib/agent-commerce";
import { findNoahReview, resolveNoahReview } from "@/lib/noah-review";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review with Noah", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function NoahReviewPage({ searchParams }: { searchParams: Promise<{ proposal?: string }> }) {
  const { proposal = "" } = await searchParams;
  let review;
  let selection;
  let failed = false;
  try {
    review = await findNoahReview(proposal);
    if (review) selection = resolveNoahReview(review, await commerceSelection(review.items.map(item => item.productId)));
  } catch { failed = true; }
  const returnTo = `/agent/review?proposal=${encodeURIComponent(proposal)}`;
  return <AppShell><main className="mx-auto max-w-3xl space-y-6 px-5 py-10">
    <h1 className="text-3xl font-semibold">Review with Noah</h1>
    {!review || !selection ? <section className="space-y-4">
      <p role="status">{failed ? "Your selection could not load. Please try again in a moment." : "This selection link has expired or is no longer available. Ask Noah to send a fresh one."}</p>
      <Link className="action-secondary" href="/agent">Ask Noah</Link>
    </section> : <>
      <p className="text-muted">Your WhatsApp selection, with current catalogue prices. Adjust quantities, choose delivery or collection, then review the full total. Each merchant has a separate checkout. Nothing is ordered until you confirm and pay.</p>
      {selection.unavailable > 0 && <p role="status">{selection.unavailable} selected {selection.unavailable === 1 ? "item is" : "items are"} no longer available to order and {selection.unavailable === 1 ? "has" : "have"} been left out.</p>}
      {selection.groups.map(group => <section className="space-y-3" key={group.vendorId}>
        <h2 className="text-xl font-semibold">{group.merchant}</h2>
        <CommerceBasket products={group.products} initialItems={group.initialItems} returnTo={returnTo} constraints={review.constraints} />
      </section>)}
      {!selection.groups.length && <p role="status">These items are no longer available to order. <Link href="/agent">Ask Noah for alternatives.</Link></p>}
      {!!review.missing.length && <section><h2 className="text-xl font-semibold">Still needed</h2><ul className="list-disc pl-5">{review.missing.map((item, index) => <li key={index}>{item.item} — {item.need}{item.optional ? " (optional)" : ""}{item.reason === "halaal_unverified" ? "; halaal listing not verified" : "; not listed"}</li>)}</ul></section>}
      {!!review.notes.length && <section aria-label="Plan notes" className="space-y-2 text-sm text-muted">{review.notes.map((note, index) => <p key={index}>{note}</p>)}</section>}
      {!!review.recipes.length && <section className="space-y-5"><h2 className="text-xl font-semibold">How to make it</h2><p className="text-sm text-muted">General cooking knowledge from Noah. Check ingredients, allergens and dietary requirements with the merchant.</p>{review.recipes.map(recipe => <article className="space-y-2" key={recipe.id}><h3 className="font-semibold">{recipe.title}</h3><p className="text-sm text-muted">Serves {recipe.serves} · Prep {recipe.prepMinutes} min · Cook {recipe.cookMinutes} min</p><ol className="list-decimal space-y-2 pl-5">{recipe.steps.map((step, index) => <li key={index}>{step}</li>)}</ol></article>)}</section>}
    </>}
  </main></AppShell>;
}
