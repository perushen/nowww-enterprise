import { prisma } from "../lib/prisma";
import { FOODLOVERS_ITEMS } from "./foodlovers-catalogue";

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
 * The pickup point defaults to Umkomaas town centre, which is not a shop door.
 * Pass the branch's real address and coordinates when you know them:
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

/** Geocoded for Umkomaas town, not any premises. */
const TOWN = { lat: -30.204475, lng: 30.800081 };

const lat = Number(process.env.FOODLOVERS_LAT);
const lng = Number(process.env.FOODLOVERS_LNG);
const placed = Number.isFinite(lat) && Number.isFinite(lng) && Boolean(process.env.FOODLOVERS_ADDRESS?.trim());
const PICKUP = placed
  ? { address: process.env.FOODLOVERS_ADDRESS!.trim(), city: process.env.FOODLOVERS_CITY?.trim() || "Umkomaas", lat, lng }
  : { address: "Food Lover's Market (proposal), Umkomaas, KwaZulu-Natal, 4170", city: "Umkomaas", ...TOWN };

const NOTE =
  "Proposal storefront for Food Lover's Market. The store has not agreed to supply and no card may be charged. " +
  "Every product and price in this range is invented and indicative, not read from any Food Lover's Market till, " +
  "website or leaflet; replace it with the store's own catalogue before showing it as theirs.";

async function main() {
  await prisma.user.upsert({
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

  const vendor = await prisma.vendor.upsert({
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
    await prisma.product.upsert({
      where: { id: item.id },
      update: data,
      create: { id: item.id, vendorId: vendor.id, category: "grocery", ...data },
    });
  }

  const listed = FOODLOVERS_ITEMS.map((i) => i.id);
  const orphaned = await prisma.product.updateMany({
    where: { vendorId: vendor.id, id: { notIn: listed }, available: true },
    data: { available: false },
  });

  const aisles = [...new Set(FOODLOVERS_ITEMS.map((i) => i.aisle))];
  console.log(`${BUSINESS_NAME}: ${FOODLOVERS_ITEMS.length} items across ${aisles.length} aisles (${aisles.join(", ")})`);
  if (orphaned.count) console.log(`withdrew ${orphaned.count} item(s) no longer listed`);
  console.log("");
  console.log("every product and price above is invented and indicative; none is confirmed by the store");
  console.log(placed
    ? `pickup ${PICKUP.lat}, ${PICKUP.lng} — confirm it is the shop door before dispatch`
    : "pickup is Umkomaas town centre, not the shop door — rerun with FOODLOVERS_ADDRESS/LAT/LNG before dispatch");
}

await main();
