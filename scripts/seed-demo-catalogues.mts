import { prisma } from "../lib/prisma";
import { DEMO_MERCHANT_RANGES } from "./demo-merchant-catalogues";
import { syncDemoCatalogues } from "./sync-demo-catalogues";

const arg = process.argv.slice(2);
if (arg.length > 1 || arg.some(x => !["--dry-run", "--apply", "--withdraw"].includes(x))) throw Error("Choose --dry-run, --apply or --withdraw.");
const mode = arg[0] ?? "--dry-run";
if (mode === "--dry-run") {
  console.log(JSON.stringify({ dryRun: true, proposalOnly: true, priceConfirmed: false, stockRemaining: null,
    stores: DEMO_MERCHANT_RANGES.map(r => ({ vendorId: r.vendorId, products: r.items.length, aisles: new Set(r.items.map(p => p.aisle)).size })) }));
} else {
  if (process.env.NOWWW_DEMO_CATALOGUE_CONFIRM !== "freshstop-and-foodlovers-proposals-only") throw Error("Explicit two-proposal catalogue confirmation is required.");
  try {
    const results = await prisma.$transaction(async tx => {
      const fresh = await tx.vendor.findUnique({ where: { id: "vendor_freshstop_umkomaas" }, select: { userId: true, proposalOnly: true, businessName: true } });
      if (!fresh || fresh.userId !== "user_freshstop_umkomaas" || !fresh.proposalOnly || fresh.businessName !== "FreshStop at Astron Umkomaas") {
        throw Error("Target does not contain the existing public FreshStop proposal. Nothing was changed.");
      }
      return syncDemoCatalogues(tx, mode === "--apply" ? "apply" : "withdraw");
    }, { isolationLevel: "Serializable", timeout: 180000 });
    console.log(JSON.stringify({ mode, results, proposalOnly: true, pricesConfirmed: false, paymentOrOrderWrites: 0 }));
  } catch {
    // Database connection errors can contain credentials; never log raw errors.
    console.error("Catalogue sync failed and its transaction was rolled back. Verify database access and that both targets are unconfirmed proposal merchants. No credentials were logged.");
    process.exitCode = 1;
  } finally { await prisma.$disconnect(); }
}
