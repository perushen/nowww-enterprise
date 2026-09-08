import { notFound } from "next/navigation";
import { getCategoryMeta } from "@/lib/categories";
import { Catalogue } from "@/components/marketplace/catalogue";
export async function generateMetadata({ params }: { params: Promise<{ type: string }> }) {
  const { type } = await params;
  const meta = getCategoryMeta(type);
  return { title: meta?.title || "Category unavailable", description: meta?.description };
}
export default async function CategoryPage({ params }: { params: Promise<{ type: string }> }) {
  const { type } = await params;
  const category = getCategoryMeta(type);
  if (!category) notFound();
  return <Catalogue initialCategory={category.type} />;
}
