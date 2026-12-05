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
 * verbatim from freshstop.co.za — Copper Chimney and Engen publish no menu I
 * could read, so every row on those two is invented and indicative.
 *
 * KFC is now a different case, and worth stating precisely. The item names,
 * prices and descriptions below were read off KFC's own published Uber Eats
 * storefront — so they are real KFC South Africa menu lines at real KFC prices,
 * not numbers I made up. But that storefront is KFC PRIMROSE in Gauteng, not
 * this branch: they are the right chain's prices from the wrong shop, and
 * nothing here has been checked against the Umkomaas till. The remaining rows
 * (burgers, wings, Krushers, sides, drinks) are well-known KFC SA lines priced
 * plausibly in the same style, not taken from any listing.
 *
 * So every row here still carries priceConfirmed false and the storefront says
 * so above the products. Replace them with the branch's own till prices before
 * showing any owner their own store.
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
  /** Where the prices came from. Different per store, so it is said per store. */
  priceProvenance: string;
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
    priceProvenance: "Copper Chimney publishes no menu, so every item and price here is an estimate and was not supplied by the merchant.",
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
    priceProvenance: "This forecourt publishes no shelf prices, so every item and price here is an estimate and was not supplied by the merchant.",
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
    priceProvenance: "Menu lines and prices were read off KFC's own published storefront for the Primrose branch in Gauteng, not this branch, and have not been checked against the Umkomaas till.",
    items: [
      // --- Read off the KFC Primrose Uber Eats storefront. Real names, real
      // prices, wrong branch. Descriptions are as listed, truncated where the
      // listing itself truncated them.
      { id: "kfc_umk_streetwise_two_pap", name: "Streetwise Two with Regular Pap", price: 52.90, aisle: "Fast food", description: "Enjoy 2 Pieces of Original Recipe Chicken...", hot: true },
      { id: "kfc_umk_streetwise_two_chips", name: "Streetwise Two with Chips", price: 52.90, aisle: "Fast food", description: "Enjoy 2 Pieces of Original Recipe Chicken...", hot: true },
      { id: "kfc_umk_streetwise_three_chips", name: "Streetwise Three with Chips", price: 74.90, aisle: "Fast food", description: "Enjoy three pieces of Original Recipe...", hot: true },
      { id: "kfc_umk_streetwise_bucket_1", name: "Streetwise Bucket For 1", price: 56.90, aisle: "Fast food", description: "Get yourself 1 Piece, 2 Zinger Wings, and 1...", hot: true },
      { id: "kfc_umk_jalapeno_loaded_fries", name: "Jalapeno Loaded Fries", price: 38.90, aisle: "Fast food", description: "Enjoy KFC's new Jalapeno loaded fries...", hot: true },
      { id: "kfc_umk_bucket_9", name: "9 Piece Bucket", price: 189.90, aisle: "Fast food", description: "Enjoy a 9 Pieces of delicious golden...", hot: true },
      { id: "kfc_umk_bucket_1_strips_piece", name: "Bucket For 1 Strips & Chicken Piece", price: 62.90, aisle: "Fast food", description: "Get yourself a 1 Piece chicken, 2 Original...", hot: true },
      { id: "kfc_umk_strips_2", name: "2 Strips", price: 24.90, aisle: "Fast food", description: "Enjoy 2 Original Recipe Chicken Strips.", hot: true },
      { id: "kfc_umk_strips_4_dip", name: "4 Strips & Dip", price: 49.90, aisle: "Fast food", description: "Enjoy 4 Original Recipe Chicken Strips with a...", hot: true },
      { id: "kfc_umk_mega_strips_dip_box", name: "Mega Strips Dip Box", price: 201.90, aisle: "Fast food", description: "10 Original Recipe Strips, 2 Large Chips,...", hot: true },

      // --- Known KFC SA lines, priced indicatively. Not read off any listing.
      { id: "kfc_umk_streetwise_two", name: "Streetwise Two", price: 44.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_streetwise_five", name: "Streetwise Five", price: 129.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_bucket_15", name: "15 Piece Bucket", price: 309.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_zinger_burger", name: "Zinger Burger", price: 64.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_zinger_burger_meal", name: "Zinger Burger Meal", price: 89.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_colonel_burger", name: "Colonel Burger", price: 49.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_colonel_burger_meal", name: "Colonel Burger Meal", price: 74.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_double_crunch_burger", name: "Double Crunch Burger", price: 59.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_crunch_burger", name: "Crunch Burger", price: 36.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_twister", name: "Twister", price: 54.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_zinger_wrap", name: "Zinger Wrap", price: 44.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_dunked_wings_6", name: "6 Dunked Wings", price: 79.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_dunked_wings_3", name: "3 Dunked Wings", price: 44.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_hot_wings_6", name: "6 Hot Wings", price: 64.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_original_2_piece", name: "2 Piece Original Recipe Chicken", price: 54.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_popcorn_regular", name: "Popcorn Chicken Regular", price: 39.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_popcorn_large", name: "Popcorn Chicken Large", price: 59.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_chips_regular", name: "Regular Chips", price: 24.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_chips_large", name: "Large Chips", price: 34.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_pap_regular", name: "Regular Pap", price: 19.90, aisle: "Fast food", hot: true },
      { id: "kfc_umk_coleslaw_regular", name: "Regular Coleslaw", price: 24.90, aisle: "Fast food" },
      { id: "kfc_umk_bread_roll", name: "Bread Roll", price: 6.90, aisle: "Fast food" },
      { id: "kfc_umk_sauce_sweet_chilli", name: "Sweet Chilli Sauce", price: 8.90, aisle: "Fast food" },
      { id: "kfc_umk_sauce_creamy_cheese", name: "Creamy Cheese Sauce", price: 8.90, aisle: "Fast food" },
      { id: "kfc_umk_krusher_bar_one", name: "Bar One Krusher", price: 39.90, aisle: "Chilled treats" },
      { id: "kfc_umk_krusher_oreo", name: "Oreo Krusher", price: 42.90, aisle: "Chilled treats" },
      { id: "kfc_umk_sundae_chocolate", name: "Chocolate Sundae", price: 24.90, aisle: "Chilled treats" },
      { id: "kfc_umk_coke_440", name: "Coca-Cola 440ml", price: 24.90, aisle: "Beverages" },
      { id: "kfc_umk_fanta_440", name: "Fanta Orange 440ml", price: 24.90, aisle: "Beverages" },
      { id: "kfc_umk_water_500", name: "Still Water 500ml", price: 16.90, aisle: "Beverages" },
    ],
  },
];

function noteFor(store: Store) {
  return (
    "Proposal storefront for " + store.businessName + ". The store has not agreed to supply and no card may " +
    "be charged. " + store.priceProvenance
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
        proposalNote: noteFor(store),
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
        proposalNote: noteFor(store),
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

    // Anything this store used to sell and no longer lists is withdrawn. Without
    // this, replacing a catalogue leaves the old rows on the shelf beside the new
    // ones, and nobody can tell which is which — which is how six invented KFC
    // products outlived the catalogue that replaced them.
    const listed = store.items.map((i) => i.id);
    const orphaned = await prisma.product.updateMany({
      where: { vendorId: vendor.id, id: { notIn: listed }, available: true },
      data: { available: false },
    });
    if (orphaned.count) console.log("  withdrew " + orphaned.count + " item(s) no longer listed");

    const aisles = [...new Set(store.items.map((i) => i.aisle))];
    console.log(vendor.businessName + ": " + store.items.length + " items across " + aisles.join(", "));
  }

  console.log("");
  console.log("not one price above is confirmed by the store it is listed under");
  console.log("pickup points are Umkomaas town centre, not the shop door - confirm before dispatch");
}

await main();
