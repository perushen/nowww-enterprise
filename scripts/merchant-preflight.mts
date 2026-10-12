import { acceptanceOrigin, auditMerchantAcceptance } from "../lib/merchant-readiness";

// Existing sessions only. No dotenv, database, upload, approval, price mutation
// or provider client is imported. All network operations are GET.
try {
  const result = await auditMerchantAcceptance({
    base: acceptanceOrigin(process.env.SMOKE_BASE_URL || "https://nowww.co.za"),
    merchantToken: process.env.MERCHANT_ACCEPTANCE_TOKEN?.trim(),
    operatorToken: process.env.MERCHANT_ACCEPTANCE_OPERATOR_TOKEN?.trim(),
    storageOrigin: process.env.NEXT_PUBLIC_SUPABASE_URL ? acceptanceOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL) : undefined,
  });
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
} catch {
  console.error("Merchant acceptance audit could not run. Check origin configuration; no application changes were made.");
  process.exitCode = 1;
}
