import { Storefront } from "@/components/marketplace/storefront";
export default async function MerchantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Storefront merchantId={id} />;
}
