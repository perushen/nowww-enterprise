import { notFound, redirect } from "next/navigation";
import { LEGACY_CATEGORY } from "@/lib/explore/taxonomy";

/** Category links from before Explore 2.0 land on their new home. */
export default async function LegacyCategoryPage({ params }: { params: Promise<{ type: string }> }) {
  const { type } = await params;
  const target = LEGACY_CATEGORY[type.toUpperCase()];
  if (!target) notFound();
  redirect("/explore/" + target);
}
