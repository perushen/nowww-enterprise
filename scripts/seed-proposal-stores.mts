import { prisma } from "../lib/prisma";
import type { Aisle } from "../lib/aisles";

/**
 * Additional PROPOSAL storefronts for the Umkomaas pilot.
 *
 * None of these businesses has agreed to supply anything. They are listed so the
 * marketplace can be shown with more than one merchant in it, and proposalOnly
 * is what stops a card being charged against any of them.
 *
 * Unlike FreshStop — which has its own script because its catalogue was taken
 * verbatim from freshstop.co.za — NONE of the items or prices here come from the
 * merchant. Their menus are not published anywhere I could read: KFC's site
 * refuses connections, and Copper Chimney has no menu online. So every row is
 * indicative, carries priceConfirmed false, and the storefront says so above the
 * products. Replace them with real shelf prices before showing any owner their
 * own store.
 *
 * Pickup coordinates are Umkomaas town centre, not the shop door. Confirm each
 * before a driver navigates to it.
 *
 * Idempotent. Run with:
 *   npx tsx --env-file=.env scripts/seed-proposal-stores.mts
 */

type Item = { id: string; name: string; price: number; aisle: Aisle; description?: string; hot?: boolean };
type Store = {
  id: string;
  userId: string;
  businessName: string;
  email: string;
  phone: string;
  address: string;
  lat: number;
  lng: number;
  items: Item[];
};

/** Geocoded for the town, not the premises. */
const TOWN = { lat: -30.204475, lng: 30.800081 };

const STORES: Store[] = [
  {
    id: "vendor_copper_chimney_umkomaas",
    userId: "user_copper_chimney_umkomaas",
    businessName: "Copper Chimney Umkomaas",
    email: "copper.chimney.umkomaas@proposal.nowww.invalid",
    phone: "+27000000002",
    address: "Copper Chimney, Umkomaas, KwaZulu-Natal, 4170",
    ...TOWN,
    items: [
      { id: "cc_umk_mutton_curry", name: "Mutton curry & rice", price: 129, aisle: "Fast food", description: "Served with rice and sambals.", hot: true },
      { id: "cc_umk_chicken_curry", name: "Chicken curry & rice", price: 109, aisle: "Fast food", description: "Served with rice and sambals.", hot: true },
      { id: "cc_umk_veg_curry", name: "Vegetable curry & rice", price: 89, aisle: "Fast food", hot: true },
      { id: "cc_umk_mutton_breyani", name: "Mutton breyani", price: 139, aisle: "Fast food", hot: true },
      { id: "cc_umk_chicken_breyani", name: "Chicken breyani", price: 115, aisle: "Fast food", hot: true },
      { id: "cc_umk_bunny_quarter", name: "Quarter bunny chow", price: 79, aisle: "Fast food", description: "Mutton or bean. Confirm the filling with the restaurant.", hot: true },
      { id: "cc_umk_roti_roll", name: "Chicken roti roll", price: 69, aisle: "Fast food", hot: true },
      { id: "cc_umk_samoosa", name: "Samoosas (4)", price: 45, aisle: "Fast food", hot: true },
      { id: "cc_umk_chip_roti", name: "Chip roti", price: 55, aisle: "Fast food", hot: true },
      { id: "cc_umk_dhal", name: "Dhal & rice", price: 75, aisle: "Fast food", hot: true },
    ],
  },
  {
    id: "vendor_engen_allys_umkomaas",
    userId: "user_engen_allys_umkomaas",
    businessName: "Engen Ally's Garage Umkomaas",
    email: "engen.allys.umkomaas@proposal.nowww.invalid",
    phone: "+27000000003",
    address: "Engen Ally's Garage, Umkomaas, KwaZulu-Natal, 4170",
    ...TOWN,
    items: [
      { id: "eng_umk_coke_500", name: "Coca-Cola 500ml", price: 18, aisle: "Beverages" },
      { id: "eng_umk_coke_2l", name: "Coca-Cola 2L", price: 39, aisle: "Beverages" },
      { id: "eng_umk_water_500", name: "Still water 500ml", price: 14, aisle: "Beverages" },
      { id: "eng_umk_energy", name: "Energy drink 440ml", price: 26, aisle: "Beverages" },
      { id: "eng_umk_coffee", name: "Filter coffee (regular)", price: 24, aisle: "Beverages", hot: true },
      { id: "eng_umk_crisps", name: "Crisps 125g", price: 22, aisle: "Snacks" },
      { id: "eng_umk_chocolate", name: "Chocolate slab 80g", price: 25, aisle: "Snacks" },
      { id: "eng_umk_biltong", name: "Biltong 100g", price: 59, aisle: "Snacks" },
      { id: "eng_umk_sweets", name: "Sweets 100g", price: 18, aisle: "Snacks" },
      { id: "eng_umk_bread_white", name: "White bread loaf", price: 23, aisle: "Bakery" },
      { id: "eng_umk_bread_brown", name: "Brown bread loaf", price: 23, aisle: "Bakery" },
      { id: "eng_umk_pie", name: "Steak pie", price: 36, aisle: "Bakery", hot: true },
      { id: "eng_umk_milk_1l", name: "Full cream milk 1L", price: 26, aisle: "Groceries" },
      { id: "eng_umk_eggs", name: "Eggs (6)", price: 32, aisle: "Groceries" },
      { id: "eng_umk_sugar", name: "White sugar 1kg", price: 34, aisle: "Groceries" },
      { id: "eng_umk_matches", name: "Matches", price: 12, aisle: "Household" },
      { id: "eng_umk_firelighters", name: "Firelighters", price: 28, aisle: "Household" },
    ],
  },
  {
    id: "vendor_kfc_umkomaas",
    userId: "user_kfc_umkomaas",
    businessName: "KFC Umkomaas",
    email: "kfc.umkomaas@proposal.nowww.invalid",
    phone: "+27000000004",
    address: "KFC, Umkomaas, KwaZulu-Natal, 4170",
    ...TOWN,
    items: [
      { id: "kfc_umk_streetwise_2", name: "Streetwise 2", price: 55, aisle: "Fast food", hot: true },
      { id: "kfc_umk_streetwise_5", name: "Streetwise 5", price: 125, aisle: "Fast food", hot: true },
      { id: "kfc_umk_zinger_burger", name: "Zinger burger", price: 65, aisle: "Fast food", hot: true },
      { id: "kfc_umk_dunked_wings", name: "Dunked wings (6)", price: 79, aisle: "Fast food", hot: true },
      { id: "kfc_umk_bucket_9", name: "9 piece bucket", price: 199, aisle: "Fast food", hot: true },
      { id: "kfc_umk_chips_reg", name: "Regular chips", price: 29, aisle: "Fast food", hot: true },
      { id: "kfc_umk_coleslaw", name: "Coleslaw", price: 29, aisle: "Fast food" },
      { id: "kfc_umk_soft_drink", name: "Soft drink 440ml", price: 25, aisle: "Beverages" },
    ],
  },
];

function noteFor(businessName: string) {
  return (
    "Proposal storefront for " + businessName + ". The store has not agreed to supply and no card may be " +
    "charged. Items and prices are INDICATIVE and were not supplied by the merchant."
  );
}

async function main() {
  for (const store of STORES) {
    const pickup = { address: store.address, city: "Umkomaas", lat: store.lat, lng: store.lng };

    await prisma.user.upsert({
      where: { id: store.userId },
      update: { name: store.businessName, address: pickup },
      create: {
        id: store.userId,
        email: store.email,
        name: store.businessName,
        phone: store.phone,
        role: "VENDOR",
        address: pickup,
      },
    });

    const vendor = await prisma.vendor.upsert({
      where: { id: store.id },
      update: {
        businessName: store.businessName,
        proposalOnly: true,
        approvalStatus: "APPROVED",
        proposalNote: noteFor(store.businessName),
      },
      create: {
        id: store.id,
        userId: store.userId,
        businessName: store.businessName,
        services: ["GROCERY", "DELIVERY"],
        // Approved so the storefront is visible; proposalOnly blocks the money.
        approvalStatus: "APPROVED",
        approvalNote: "Proposal storefront, approved for demonstration only.",
        proposalOnly: true,
        proposalNote: noteFor(store.businessName),
      },
    });

    for (const item of store.items) {
      const data = {
        name: item.name,
        price: item.price,
        description: item.description ?? null,
        // No imagery: none of these merchants publishes product pictures I could
        // reference, and their logos are trademarks I have no licence to place.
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

    const aisles = [...new Set(store.items.map((i) => i.aisle))];
    console.log(vendor.businessName + ": " + store.items.length + " items across " + aisles.join(", "));
  }

  console.log("\nevery price above is indicative and was not supplied by the merchant");
  console.log("pickup points are Umkomaas town centre, not the shop door - confirm before dispatch");
}

await main();
