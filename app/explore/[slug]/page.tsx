import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CategoryView } from "@/components/explore/category-view";
import { categoryById, subcategoryOf } from "@/lib/explore/taxonomy";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const category = categoryById(slug);
  return category ? { title: category.label, description: category.blurb } : { title: "Category unavailable" };
}

export default async function ExploreCategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const category = categoryById(slug);
  if (!category) notFound();
  const { sub } = await searchParams;
  const initialSub = typeof sub === "string" && subcategoryOf(category, sub) ? sub : null;
  // Keyed so arriving at a different section starts that section fresh.
  return <CategoryView key={category.id + ":" + (initialSub ?? "")} categoryId={category.id} initialSub={initialSub} />;
}
