import { prisma } from "../lib/prisma";

/**
 * Creates the FreshStop at Caltex Umkomaas storefront as a PROPOSAL.
 *
 * The store has not agreed to supply anything. It is listed so the business can
 * be shown its own storefront, its own orders and its own dispatch. The
 * proposalOnly flag is what stops a card ever being charged against it, and
 * priceConfirmed=false is what stops an indicative price being read as theirs.
 *
 * Idempotent: fixed ids, so running it twice updates rather than duplicates.
 * Run with:  npx tsx --env-file=.env scripts/seed-proposal-store.mts
 */

const VENDOR_ID = "vendor_freshstop_umkomaas";
const USER_ID = "user_freshstop_umkomaas";

/** Geocoded from 117 Craigieburn Drive, Umkomaas 4170. Confirm before drivers navigate to it. */
const PICKUP = {
  address: "FreshStop at Caltex, 117 Craigieburn Drive, Umkomaas, KwaZulu-Natal, 4170",
  // The catalogue shows this as the merchant's location.
  city: "Umkomaas",
  lat: -30.209745,
  lng: 30.760615,
};

/**
 * Indicative prices in rand. freshstop.co.za publishes no prices and forecourt
 * pricing is per store, so not one of these is confirmed by the merchant. Every
 * row carries priceConfirmed: false and the storefront says so.
 */
const PRODUCTS: Array<{ id: string; name: string; price: number; hot?: boolean }> = [
  { id: "fs_umk_bread_white", name: "Fresh white bread loaf", price: 22 },
  { id: "fs_umk_bread_brown", name: "Fresh brown bread loaf", price: 22 },
  { id: "fs_umk_milk_1l", name: "Full cream milk 1L", price: 25 },
  { id: "fs_umk_milk_2l", name: "Full cream milk 2L", price: 44 },
  { id: "fs_umk_biltong", name: "Beef biltong 100g", price: 55 },
  { id: "fs_umk_crisps", name: "Crisps 125g", price: 18 },
  { id: "fs_umk_doughnut", name: "Doughnut", price: 16 },
  { id: "fs_umk_cappuccino", name: "Seattle cappuccino (regular)", price: 38, hot: true },
  { id: "fs_umk_americano", name: "Seattle americano (regular)", price: 32, hot: true },
  { id: "fs_umk_burger", name: "Grill to Go burger", price: 65, hot: true },
  { id: "fs_umk_chicken", name: "Crispy chicken 2 piece", price: 55, hot: true },
  { id: "fs_umk_fishchips", name: "Fish & chips", price: 80, hot: true },
  { id: "fs_umk_pie", name: "Steak & kidney pie", price: 34, hot: true },
];

async function main() {
  await prisma.user.upsert({
    where: { id: USER_ID },
    update: { name: "FreshStop at Caltex Umkomaas", address: PICKUP },
    create: {
      id: USER_ID,
      email: "freshstop.umkomaas@proposal.nowww.invalid",
      name: "FreshStop at Caltex Umkomaas",
      phone: "+27000000001",
      role: "VENDOR",
      address: PICKUP,
    },
  });

  const vendor = await prisma.vendor.upsert({
    where: { id: VENDOR_ID },
    update: {
      proposalOnly: true,
      // Restores a storefront that was withdrawn from the catalogue. Only run
      // this against a deployment that actually has the proposal payment guard:
      // older code has no such guard and would offer a real card payment.
      approvalStatus: "APPROVED",
      proposalNote:
        "Proposal storefront for FreshStop at Caltex Umkomaas. The store has not agreed to supply. No card may be charged.",
    },
    create: {
      id: VENDOR_ID,
      userId: USER_ID,
      businessName: "FreshStop at Caltex Umkomaas",
      services: ["GROCERY", "DELIVERY"],
      // Approved so the storefront is visible; proposalOnly is what blocks money.
      approvalStatus: "APPROVED",
      approvalNote: "Proposal storefront, approved for demonstration only.",
      proposalOnly: true,
      proposalNote:
        "Proposal storefront for FreshStop at Caltex Umkomaas. The store has not agreed to supply. No card may be charged.",
    },
  });

  for (const p of PRODUCTS) {
    await prisma.product.upsert({
      where: { id: p.id },
      update: { name: p.name, price: p.price, servedHot: Boolean(p.hot), priceConfirmed: false, available: true },
      create: {
        id: p.id,
        vendorId: vendor.id,
        name: p.name,
        price: p.price,
        category: "grocery",
        available: true,
        servedHot: Boolean(p.hot),
        priceConfirmed: false,
      },
    });
  }

  const hot = PRODUCTS.filter((p) => p.hot).length;
  console.log(`${vendor.businessName}: ${PRODUCTS.length} products (${hot} hot), proposalOnly=${vendor.proposalOnly}`);
  console.log(`pickup ${PICKUP.lat}, ${PICKUP.lng} — unverified street geocode, confirm before dispatch`);
}

await main();
