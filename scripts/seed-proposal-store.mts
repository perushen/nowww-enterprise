import { prisma } from "../lib/prisma";
import type { Aisle } from "../lib/aisles";

/**
 * FreshStop at Astron Umkomaas, as a PROPOSAL storefront.
 *
 * The store has not agreed to supply anything. It is listed so the business can
 * be shown its own storefront, its own orders and its own dispatch. proposalOnly
 * is what stops a card ever being charged against it.
 *
 * Items and prices are taken verbatim from freshstop.co.za: the Grill to Go and
 * Crispy Chicken menus, which the brand publishes as poster images. They are the
 * brand's published prices, not this franchise's till prices, so every row stays
 * priceConfirmed: false until someone at the store confirms them.
 *
 * Imagery is referenced from FreshStop's own CDN rather than copied, so it stays
 * under their control. Their menus carry no photograph of an individual item,
 * only range artwork, so each item shows the artwork for its range — the same
 * caveat their own menu prints: images are for illustrative purposes only.
 *
 * Idempotent. Run with:
 *   npx tsx --env-file=.env scripts/seed-proposal-store.mts
 */

/** Astron Energy is the South African forecourt brand that replaced Caltex. */
const BUSINESS_NAME = "FreshStop at Astron Umkomaas";
const VENDOR_ID = "vendor_freshstop_umkomaas";
const USER_ID = "user_freshstop_umkomaas";

/** Geocoded from 117 Craigieburn Drive, Umkomaas 4170. Confirm before drivers navigate to it. */
const PICKUP = {
  address: "FreshStop at Astron, 117 Craigieburn Drive, Umkomaas, KwaZulu-Natal, 4170",
  city: "Umkomaas",
  lat: -30.209745,
  lng: 30.760615,
};

/**
 * Range artwork in NOWWW's monochrome treatment, white on black. Produced from
 * FreshStop's published Grill to Go and Crispy Chicken marks by
 * scripts/build-mono-logos.mts.
 */
const ART = {
  grill: "/logos/grill-to-go.png",
  crispy: "/logos/crispy-chicken.png",
};

type Item = { id: string; name: string; price: number; description?: string; image: string; hot?: boolean; aisle?: Aisle };

/** Grill to Go — All-Day Breakfast. */
const BREAKFAST: Item[] = [
  { id: "fs_g2g_egg_cheese_muffin", name: "Egg & Cheese Muffin", price: 29.99, description: "2 Eggs, Double Cheese & Tomato on an English Muffin", image: ART.grill, hot: true },
  { id: "fs_g2g_sunrise_brekkie", name: "Sunrise Brekkie", price: 34.99, description: "Bacon, Egg & Cheese on an English Muffin", image: ART.grill, hot: true },
  { id: "fs_g2g_toasted_breakfast", name: "Toasted Breakfast Sandwich", price: 39.99, description: "100% Beef Patty, Cheese & Egg", image: ART.grill, hot: true },
  { id: "fs_g2g_early_bird", name: "Early Bird", price: 44.99, description: "100% Beef Patty, Hashbrown, Egg & Cheese on an English Muffin", image: ART.grill, hot: true },
  { id: "fs_g2g_big_brekkie", name: "Big Brekkie", price: 49.99, description: "100% Beef Patty, Bacon, Egg & Cheese with our Signature Sauce on an English Muffin", image: ART.grill, hot: true },
  { id: "fs_g2g_breakfast_burger", name: "Breakfast Burger", price: 54.99, description: "100% Beef Patty, Bacon, Egg, Lettuce & Tomato on a Seeded Bun", image: ART.grill, hot: true },
];

/** Grill to Go — Flame Grilled Chicken. */
const CHICKEN: Item[] = [
  { id: "fs_g2g_quarter_chicken", name: "1/4 Chicken", price: 39.99, image: ART.grill, hot: true },
  { id: "fs_g2g_strips_chips", name: "5 Chicken Strips & Chips", price: 39.99, image: ART.grill, hot: true },
  { id: "fs_g2g_strips_rice", name: "5 Chicken Strips & Spicy Rice", price: 39.99, image: ART.grill, hot: true },
  { id: "fs_g2g_half_chicken", name: "Half Chicken", price: 79.99, image: ART.grill, hot: true },
  { id: "fs_g2g_full_chicken", name: "Full Chicken", price: 149.99, image: ART.grill, hot: true },
  { id: "fs_g2g_full_chicken_rolls", name: "Full Chicken & 4 Seeded Rolls & 4 Small Chips", price: 209.99, image: ART.grill, hot: true },
];

/** Grill to Go — Grilled Burgers & Wraps. */
const BURGERS: Item[] = [
  { id: "fs_g2g_beef_snack_burger", name: "Beef Snack Burger", price: 24.99, image: ART.grill, hot: true },
  { id: "fs_g2g_boerewors_roll", name: "Boerewors Roll", price: 39.99, image: ART.grill, hot: true },
  { id: "fs_g2g_grilled_chicken_burger", name: "Grilled Chicken Burger", price: 39.99, description: "Grilled Chicken Fillet, Lettuce & Tomato", image: ART.grill, hot: true },
  { id: "fs_g2g_grilled_chicken_wrap", name: "Grilled Chicken Wrap", price: 39.99, description: "Grilled Chicken Tenders, Lettuce, Tomato & our Signature Sauce", image: ART.grill, hot: true },
  { id: "fs_g2g_big_bird_burger", name: "Big Bird Burger", price: 59.99, description: "2 x Grilled Chicken Fillets, Cheese, Lettuce, Onion & Gherkins", image: ART.grill, hot: true },
  { id: "fs_g2g_beef_burger", name: "Beef Burger", price: 44.99, image: ART.grill, hot: true },
  { id: "fs_g2g_tall_boy_burger", name: "Tall Boy Burger", price: 54.99, description: "Double 100% Beef Patties, Cheese, Lettuce, Onion, Gherkins & our Signature Sauce on a 3-Tier Bun", image: ART.grill, hot: true },
  { id: "fs_g2g_double_trouble", name: "Double Trouble Beef Burger", price: 89.99, description: "Double 100% Beef Patties, Double Bacon, Cheese, Tomato, Onion, Lettuce & our Signature Sauce", image: ART.grill, hot: true },
  { id: "fs_g2g_big_boy_burger", name: "Big Boy Beef Burger", price: 119.99, description: "Double 100% Beef Patties, Double Bacon, Cheese, Tomato, Onion, Lettuce & our Signature Sauce", image: ART.grill, hot: true },
];

/** Grill to Go — Combos. The merchant's own menu marks these NON-HALAAL. */
const COMBOS: Item[] = [
  { id: "fs_g2g_mega_meal", name: "Mega Meal", price: 69.99, description: "1/4 Grilled Chicken, Beef Snack Burger & Small Chips. Non-halaal menu.", image: ART.grill, hot: true },
  { id: "fs_g2g_chicken_meal", name: "Chicken Meal", price: 79.99, description: "1/4 Grilled Chicken, Grilled Chicken Fillet Burger & Small Chips. Non-halaal menu.", image: ART.grill, hot: true },
  { id: "fs_g2g_party_for_two", name: "Party for Two", price: 149.99, description: "2 x 1/4 Grilled Chicken, 2 x Beef Snack Burgers & 2 x Small Chips. Non-halaal menu.", image: ART.grill, hot: true },
];

/** Chips and add-ons. */
const SIDES: Item[] = [
  { id: "fs_g2g_small_chips", name: "Small Chips", price: 9.99, image: ART.grill, hot: true },
  { id: "fs_g2g_medium_chips", name: "Medium Chips", price: 19.99, image: ART.grill, hot: true },
  { id: "fs_g2g_large_chips", name: "Large Chips", price: 29.99, image: ART.grill, hot: true },
  { id: "fs_g2g_cheese_slice", name: "Cheese Slice", price: 5.0, description: "Add on", image: ART.grill },
  { id: "fs_g2g_extra_sauce", name: "Extra Sauce", price: 5.0, description: "Add on", image: ART.grill },
  { id: "fs_g2g_seeded_roll", name: "Seeded Roll", price: 9.99, description: "Add on", image: ART.grill },
];

/**
 * Crispy Chicken — Daily Deals. Each is offered on its own day, which the
 * merchant's own naming already says. The description repeats it so nobody
 * orders Tuesday's deal on a Friday.
 */
const DAILY_DEALS: Item[] = [
  { id: "fs_cc_on_the_double", name: "On The Double", price: 44.99, description: "2 Snack Burgers. Monday deal.", image: ART.crispy, hot: true },
  { id: "fs_cc_two_piece_tuesday", name: "2-Piece Tuesday", price: 44.99, description: "2-Piece Chicken & Small Chips. Tuesday deal.", image: ART.crispy, hot: true },
  { id: "fs_cc_friendsday", name: "Friendsday", price: 79.99, description: "2 Fillet Burgers & 2 Small Chips. Wednesday deal.", image: ART.crispy, hot: true },
  { id: "fs_cc_tender_thursday", name: "Tender Thursday", price: 49.99, description: "5-Piece Chicken Strips & Small Chips. Thursday deal.", image: ART.crispy, hot: true },
  { id: "fs_cc_royal_feast", name: "Royal Feast", price: 69.99, description: "King Crispy Burger, 1-Piece Chicken & Small Chips. Friday deal.", image: ART.crispy, hot: true },
  { id: "fs_cc_game_day", name: "Game Day", price: 159.99, description: "9-Piece Barrel. Saturday deal.", image: ART.crispy, hot: true },
  { id: "fs_cc_family_feast", name: "Family Feast", price: 169.99, description: "2 Fillet Burgers, 2 Snack Burgers, 4-Piece Chicken Strips & 4 Small Chips. Sunday deal.", image: ART.crispy, hot: true },
];

/**
 * The merchant's own menu sections, carried across so a row never falls back to
 * a bare category word. Where the menu gives an item its own wording, both are
 * shown: the section it sits under, then their description of it.
 */
function inSection(section: string, aisle: Aisle, items: Item[]) {
  return items.map((item) => ({
    ...item,
    aisle,
    description: item.description ? section + " · " + item.description : section,
  }));
}

const PRODUCTS: Item[] = [
  ...inSection("Grill to Go · All-Day Breakfast", "Fast food", BREAKFAST),
  ...inSection("Grill to Go · Flame Grilled Chicken", "Fast food", CHICKEN),
  ...inSection("Grill to Go · Grilled Burgers & Wraps", "Fast food", BURGERS),
  ...inSection("Grill to Go · Combos", "Fast food", COMBOS),
  ...inSection("Grill to Go", "Fast food", SIDES),
  ...inSection("Crispy Chicken · Daily Deals", "Fast food", DAILY_DEALS),
];

const NOTE =
  "Proposal storefront for FreshStop at Astron Umkomaas. The store has not agreed to supply. No card may be charged. Items and prices are taken from freshstop.co.za and are the brand's published prices, not this store's till prices.";

async function main() {
  await prisma.user.upsert({
    where: { id: USER_ID },
    update: { name: BUSINESS_NAME, address: PICKUP },
    create: {
      id: USER_ID,
      email: "freshstop.umkomaas@proposal.nowww.invalid",
      name: BUSINESS_NAME,
      phone: "+27000000001",
      role: "VENDOR",
      address: PICKUP,
    },
  });

  const vendor = await prisma.vendor.upsert({
    where: { id: VENDOR_ID },
    update: {
      // Included so a rename actually reaches the live row; without it the
      // storefront kept its old trading name however often this was run.
      businessName: BUSINESS_NAME,
      proposalOnly: true,
      // The pilot merchant, so it leads the browse list. An operator choice
      // about placement, not a claim about the shop.
      featured: true,
      // Restores a storefront that was withdrawn from the catalogue. Only run
      // this against a deployment that has the proposal payment guard.
      approvalStatus: "APPROVED",
      proposalNote: NOTE,
    },
    create: {
      id: VENDOR_ID,
      userId: USER_ID,
      businessName: BUSINESS_NAME,
      services: ["GROCERY", "DELIVERY"],
      approvalStatus: "APPROVED",
      approvalNote: "Proposal storefront, approved for demonstration only.",
      proposalOnly: true,
      // The pilot merchant, so it leads the browse list. An operator choice
      // about placement, not a claim about the shop.
      featured: true,
      proposalNote: NOTE,
    },
  });

  for (const p of PRODUCTS) {
    const data = {
      name: p.name,
      price: p.price,
      description: p.description ?? null,
      imageUrl: p.image,
      aisle: p.aisle ?? "Fast food",
      servedHot: Boolean(p.hot),
      priceConfirmed: false,
      available: true,
    };
    await prisma.product.upsert({
      where: { id: p.id },
      update: data,
      create: { id: p.id, vendorId: vendor.id, category: "grocery", ...data },
    });
  }

  // The first pass at this storefront invented a convenience-store range with
  // invented prices. Those rows are withdrawn rather than left beside a verbatim
  // catalogue, where nobody could tell which was which.
  const invented = await prisma.product.updateMany({
    where: { vendorId: vendor.id, id: { startsWith: "fs_umk_" } },
    data: { available: false },
  });

  console.log(vendor.businessName + ": " + PRODUCTS.length + " products, " + PRODUCTS.filter((p) => p.hot).length + " hot");
  console.log("withdrew " + invented.count + " earlier invented products");
  console.log("pickup " + PICKUP.lat + ", " + PICKUP.lng + " — unverified street geocode, confirm before dispatch");
}

await main();
