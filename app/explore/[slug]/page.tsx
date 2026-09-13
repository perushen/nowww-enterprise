import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CategoryView } from "@/components/explore/category-view";
import { categoryById } from "@/lib/explore/taxonomy";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const category = categoryById(slug);
  return category ? { title: category.label, description: category.blurb } : { title: "Category unavailable" };
}

export default async function ExploreCategoryPage({ params }: Props) {
  const { slug } = await params;
  const category = categoryById(slug);
  if (!category) notFound();
  return <CategoryView key={category.id} categoryId={category.id} />;
}
