import { Catalogue } from "@/components/marketplace/catalogue";
export default async function MerchantPage({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <Catalogue merchantId={id} />; }
