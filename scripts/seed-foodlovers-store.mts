import { prisma } from "../lib/prisma";
import { FOODLOVERS_ITEMS } from "./foodlovers-catalogue";
import { assertFoodloversProposalTarget, foodloversProposalPickup } from "./foodlovers-proposal-safety";

/**
 * Food Lover's Market, as a PROPOSAL storefront with a full supermarket range.
 *
 * The business has not agreed to supply anything. It is listed so it can be
 * shown its own storefront, and what Noah does with a range this wide:
 * recipes with their method, whole meals for a crowd, long shopping lists.
 * proposalOnly is what stops a card ever being charged against it, and Noah's
 * plans show it as a preview with no basket button.
 *
 * Every product and price is invented and indicative (see
 * scripts/foodlovers-catalogue.ts), so every row is priceConfirmed: false.
 * Replace the range with the store's own catalogue -- the merchant console's
 * CSV import -- the day the store agrees, then switch proposalOnly off from the
 * operator console once its documents are approved.
 *
 * Dry-run by default: no database is contacted. To apply after target review,
 * set NOWWW_PROPOSAL_SEED_CONFIRM=vendor_foodlovers_proposal and pass --apply.
 * An operational merchant or any confirmed catalogue product refuses the seed.
 * All writes are one transaction; only orphaned fl_ proposal rows are withdrawn.
 * The branch is unlocated by default. Pass its real address and coordinates:
 *
 *   FOODLOVERS_ADDRESS="..." FOODLOVERS_LAT=-30.0 FOODLOVERS_LNG=30.0 \
 *     npx tsx --env-file=.env scripts/seed-foodlovers-store.mts
 *
 * Idempotent: run it again after editing the catalogue, and anything no longer
 * listed is withdrawn rather than left on the shelf.
 */

const BUSINESS_NAME = "Food Lover's Market";
const VENDOR_ID = "vendor_foodlovers_proposal";
const USER_ID = "user_foodlovers_proposal";

const PICKUP = foodloversProposalPickup(process.env);

const NOTE =
  "Proposal storefront for Food Lover's Market. The store has not agreed to supply and no card may be charged. " +
  "Every product and price in this range is invented and indicative, not read from any Food Lover's Market till, " +
  "website or leaflet; replace it with the store's own catalogue before showing it as theirs.";

async function main() {
  const args = process.argv.slice(2);
  if (args.some(arg => !["--apply", "--dry-run"].includes(arg)) || (args.includes("--apply") && args.includes("--dry-run"))) {
    throw Error("Use --dry-run (default) or --apply, not both.");
  }
  if (!args.includes("--apply")) {
    console.log(JSON.stringify({ dryRun: true, vendorId: VENDOR_ID, products: FOODLOVERS_ITEMS.length,
      proposalOnly: true, priceConfirmed: false, source: "illustrative", pickup: PICKUP }));
    return;
  }
  if (process.env.NOWWW_PROPOSAL_SEED_CONFIRM !== VENDOR_ID) {
    throw Error("Applying proposal data requires NOWWW_PROPOSAL_SEED_CONFIRM=vendor_foodlovers_proposal against the approved target database.");
  }
  try {
    const orphaned = await prisma.$transaction(async (tx) => {
      // Serialise reruns and merchant approval against the existing vendor row.
      await tx.$queryRaw`SELECT "id" FROM "Vendor" WHERE "id" = ${VENDOR_ID} FOR UPDATE`;
      const existingVendor = await tx.vendor.findUnique({ where: { id: VENDOR_ID }, select: { userId: true, proposalOnly: true } });
      const existingProducts = await tx.product.findMany({
        where: { OR: [{ vendorId: VENDOR_ID }, { id: { in: FOODLOVERS_ITEMS.map(item => item.id) } }] },
        select: { vendorId: true, priceConfirmed: true },
      });
      assertFoodloversProposalTarget(existingVendor, existingProducts);
      const existingUser = await tx.user.findUnique({ where: { id: USER_ID }, select: { role: true } });
      if (existingUser && existingUser.role !== "VENDOR") throw Error("Refusing to change an existing non-merchant identity.");
      await tx.user.upsert({
        where: { id: USER_ID },
        update: { name: BUSINESS_NAME, address: PICKUP },
        create: {
          id: USER_ID,
          email: "foodlovers.market@proposal.nowww.invalid",
          name: BUSINESS_NAME,
          phone: "+27000000010",
          role: "VENDOR",
          address: PICKUP,
        },
      });

      const vendor = await tx.vendor.upsert({
        where: { id: VENDOR_ID },
        update: { businessName: BUSINESS_NAME, proposalOnly: true, approvalStatus: "APPROVED", proposalNote: NOTE, pickupVerified: false },
        create: {
          id: VENDOR_ID,
          userId: USER_ID,
          businessName: BUSINESS_NAME,
          services: ["GROCERY", "DELIVERY"],
          // Approved so the storefront is visible; proposalOnly blocks the money.
          approvalStatus: "APPROVED",
          approvalNote: "Proposal storefront, approved for demonstration only.",
          proposalOnly: true,
          proposalNote: NOTE,
          pickupVerified: false,
        },
      });

      for (const item of FOODLOVERS_ITEMS) {
        const data = {
          name: item.name,
          price: item.price,
          description: item.description ?? null,
          // No imagery: the store publishes none we may reference for this range.
          imageUrl: null,
          aisle: item.aisle,
          servedHot: Boolean(item.hot),
          priceConfirmed: false,
          available: true,
        };
        await tx.product.upsert({
          where: { id: item.id },
          update: data,
          create: { id: item.id, vendorId: vendor.id, category: "grocery", ...data },
        });
      }

      const listed = FOODLOVERS_ITEMS.map((i) => i.id);
      return tx.product.updateMany({
        where: { vendorId: vendor.id, id: { startsWith: "fl_", notIn: listed }, available: true },
        data: { available: false },
      });
    }, { isolationLevel: "Serializable", timeout: 60000 });

    const aisles = [...new Set(FOODLOVERS_ITEMS.map((i) => i.aisle))];
    console.log(`${BUSINESS_NAME}: ${FOODLOVERS_ITEMS.length} items across ${aisles.length} aisles (${aisles.join(", ")})`);
    if (orphaned.count) console.log(`withdrew ${orphaned.count} item(s) no longer listed`);
    console.log("");
    console.log("every product and price above is invented and indicative; none is confirmed by the store");
    console.log("pickup remains unverified; a real branch and merchant-confirmed catalogue are required before dispatch");
  } finally {
    await prisma.$disconnect();
  }
}

await main();
