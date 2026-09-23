import { hasSupabase } from "@/lib/env";
import { PRODUCT_IMAGES_BUCKET, ProductImageError } from "@/lib/product-images";
import { supabaseForCaller } from "@/lib/storage/onboarding-bucket";

/**
 * Whether a product photo is really in storage, asked as the merchant.
 *
 * With the caller's own session, like the documents bucket, so no service key
 * is held and the bucket's policies stay the enforcement. The photos bucket is
 * readable by anyone, so this answers "is it there", not "may they read it";
 * ownership is settled before this is asked, by the path's exact shape.
 */
 type ProductImageStorage = { exists(path: string): Promise<boolean> };

/** Test seam, as lib/storage/onboarding-bucket.ts. Nothing in the application sets it. */
const globalForStorage = globalThis as unknown as {
  nowwwProductImageStorage?: (req: Request) => Promise<ProductImageStorage>;
};

export async function productImageStorage(req: Request): Promise<ProductImageStorage> {
  if (globalForStorage.nowwwProductImageStorage) return globalForStorage.nowwwProductImageStorage(req);
  if (!hasSupabase()) throw new ProductImageError("Photo upload is not configured on this deployment.", 503);
  const bucket = (await supabaseForCaller(req)).storage.from(PRODUCT_IMAGES_BUCKET);
  return {
    async exists(path: string) {
      const { data, error } = await bucket.createSignedUrl(path, 30);
      return Boolean(!error && data?.signedUrl);
    },
  };
}
