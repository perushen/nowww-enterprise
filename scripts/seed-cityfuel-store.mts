import { prisma } from "../lib/prisma";
import type { Aisle } from "../lib/aisles";

/**
 * CityFuel Durban North, as a PROPOSAL storefront.
 *
 * The store has NOT agreed to supply anything. It is listed so the marketplace
 * can be shown with a second forecourt convenience shop alongside the FreshStop
 * at Astron one, and proposalOnly is what stops a card ever being charged
 * against it.
 *
 * Where this catalogue comes from, and what that means:
 *
 *  - Most rows below are real branded lines and shelf prices read off this
 *    branch's own storefront on Uber Eats. They are Durban North's published
 *    prices, but read off a third-party listing rather than confirmed by the
 *    store, and a listing lags the till - so every row stays priceConfirmed:
 *    false.
 *  - A smaller set of rows is INDICATIVE: the forecourt staples a garage shop
 *    always carries (cooldrinks, coffee, milk, bread, eggs, sugar, the hot
 *    counter, tobacco). Those were not read off any menu and their prices are
 *    guesses. Each says so in its own description.
 *  - A few lines were visible at Durban North but their prices were cut off in
 *    the capture. Their names are real, their prices are guesses, and they say
 *    so too.
 *
 * Nothing here was supplied or confirmed by CityFuel. Confirm prices against the
 * Durban North till before showing the owner their own store.
 *
 * No product imagery: those photographs belong to Uber Eats and the brands.
 * The CityFuel logo is set separately, by scripts/set-merchant-logos.mts, at
 * the owner's direction.
 *
 * Pickup coordinates are the Durban North suburb, not the shop door.
 * cityfuel.co.za lists Durban North as "coming soon" and publishes no street
 * address, although the branch trades on Uber Eats. Confirm the door before a
 * driver navigates to it.
 *
 * The vendor id still reads "umkomaas". It is an internal key; renaming it would
 * orphan references for no benefit a customer can see.
 *
 * Idempotent. Run with:
 *   npx tsx --env-file=.env scripts/seed-cityfuel-store.mts
 */

const BUSINESS_NAME = "CityFuel Durban North";
const VENDOR_ID = "vendor_cityfuel_umkomaas";
const USER_ID = "user_cityfuel_umkomaas";
const EMAIL = "cityfuel.umkomaas@proposal.nowww.invalid";
const PHONE = "+27000000005";

/** Geocoded for the suburb, not the premises. */
const PICKUP = {
  address: "CityFuel Durban North, Durban North, KwaZulu-Natal",
  city: "Durban North",
  lat: -29.780556,
  lng: 31.035833,
};

/** Said once, so an indicative row can never be mistaken for a shelf price. */
const GUESS = "Indicative price, not read off any CityFuel menu.";

/** For a real line whose price was illegible in the Durban North capture. */
const PRICE_UNREAD = "Stocked at CityFuel Durban North, price not legible. " + GUESS;

type Item = { id: string; name: string; price: number; aisle: Aisle; description?: string; hot?: boolean };

/** Hot counter. Entirely indicative — the Durban North storefront lists no cooked-to-order menu. */
const FAST_FOOD: Item[] = [
  { id: "cf_umk_boerewors_roll", name: "Boerewors roll", price: 45, aisle: "Fast food", description: GUESS, hot: true },
  { id: "cf_umk_beef_burger", name: "Beef burger", price: 55, aisle: "Fast food", description: GUESS, hot: true },
  { id: "cf_umk_chips_regular", name: "Regular chips", price: 29, aisle: "Fast food", description: GUESS, hot: true },
  { id: "cf_umk_toasted_sandwich", name: "Toasted cheese & tomato sandwich", price: 39, aisle: "Fast food", description: GUESS, hot: true },
];

/** Piemans pies, sold hot from the warmer. Prices as listed at Durban North. */
const READY_MEALS: Item[] = [
  { id: "cf_umk_pieman_cornish", name: "Piemans Cornish Pasty Classic Pie", price: 49, aisle: "Ready meals", hot: true },
  { id: "cf_umk_pieman_chicken_mushroom", name: "Piemans Chicken & Mushroom Pie", price: 49, aisle: "Ready meals", hot: true },
  { id: "cf_umk_pieman_cheese_griller", name: "Piemans Cheese Griller Pie", price: 49, aisle: "Ready meals", hot: true },
];

const BAKERY: Item[] = [
  { id: "cf_umk_twix_secret_centre", name: "Twix Secret Centre Biscuits 132g", price: 138, aisle: "Bakery" },
  { id: "cf_umk_twix_cookies", name: "Twix Cookies Caramel & Chocolate", price: 136.5, aisle: "Bakery" },
  { id: "cf_umk_choc_kits_white", name: "Choc-Kits White Choc Vanilla", price: 42, aisle: "Bakery", description: PRICE_UNREAD },
];

const FRESH_PRODUCE: Item[] = [
  { id: "cf_umk_onion_packet", name: "Onion Packet 1kg", price: 39.99, aisle: "Fresh produce" },
  { id: "cf_umk_potato_packet", name: "Potato Packet", price: 34, aisle: "Fresh produce" },
];

/** Sanpellegrino is a Durban North shelf price. The rest of this aisle is a guess. */
const BEVERAGES: Item[] = [
  { id: "cf_umk_sanpellegrino_melograno", name: "Sanpellegrino Melograno & Arancia 330ml", price: 42, aisle: "Beverages", description: "Durban North was running this at 40% off. The undiscounted shelf price is used here." },
  { id: "cf_umk_monster_pacific_punch", name: "Monster Energy Pacific Punch 500ml", price: 32, aisle: "Beverages", description: PRICE_UNREAD },
  { id: "cf_umk_monster_ultra", name: "Monster Ultra Zero Sugar 500ml", price: 32, aisle: "Beverages", description: PRICE_UNREAD },
  { id: "cf_umk_redbull_white_peach", name: "Red Bull Summer Edition White Peach 250ml", price: 34, aisle: "Beverages", description: PRICE_UNREAD },
  { id: "cf_umk_coke_500", name: "Coca-Cola 500ml", price: 18, aisle: "Beverages", description: GUESS },
  { id: "cf_umk_coke_2l", name: "Coca-Cola 2L", price: 39, aisle: "Beverages", description: GUESS },
  { id: "cf_umk_fanta_500", name: "Fanta Orange 500ml", price: 18, aisle: "Beverages", description: GUESS },
  { id: "cf_umk_water_500", name: "Still water 500ml", price: 14, aisle: "Beverages", description: GUESS },
  { id: "cf_umk_liquifruit_330", name: "Liqui-Fruit 330ml", price: 18, aisle: "Beverages", description: GUESS },
  { id: "cf_umk_filter_coffee", name: "Filter coffee (regular)", price: 24, aisle: "Beverages", description: GUESS, hot: true },
  { id: "cf_umk_cappuccino", name: "Cappuccino", price: 32, aisle: "Beverages", description: GUESS, hot: true },
];

const SNACKS: Item[] = [
  { id: "cf_umk_jumpin_jack_salted", name: "Jumping Jack Salted Popcorn", price: 45, aisle: "Snacks" },
  { id: "cf_umk_jumpin_jack_cheddar", name: "Jumping Jack White Cheddar Popcorn", price: 45, aisle: "Snacks" },
  { id: "cf_umk_jumpin_jack_cheese_onion", name: "Jumping Jack Cheese & Green Onion Popcorn", price: 45, aisle: "Snacks" },
  { id: "cf_umk_simba_ghost_pops", name: "Simba Ghost Pops 100g", price: 28, aisle: "Snacks" },
  { id: "cf_umk_oreo_biscuits", name: "Oreo Original Biscuits 128g", price: 31, aisle: "Snacks" },
  { id: "cf_umk_skittles_fruit", name: "Skittles Fruit 38g", price: 23, aisle: "Snacks" },
  { id: "cf_umk_fritos_bbq", name: "Fritos Bbq 120g", price: 33, aisle: "Snacks" },
  { id: "cf_umk_fritos_tomato", name: "Fritos Tomato 120g", price: 31, aisle: "Snacks" },
  { id: "cf_umk_big_korn_bites_bbq", name: "Willards Big Korn Bites Bbq 120g", price: 37, aisle: "Snacks" },
  { id: "cf_umk_blue_diamond_wasabi", name: "Blue Diamond Almonds Wasabi & Soy Sauce", price: 141, aisle: "Snacks" },
  { id: "cf_umk_blue_diamond_smokehouse", name: "Blue Diamond Almonds Smokehouse", price: 141, aisle: "Snacks" },
  { id: "cf_umk_blue_diamond_habanero", name: "Blue Diamond Almonds Habanero BBQ", price: 141, aisle: "Snacks" },
];

const SWEETS: Item[] = [
  { id: "cf_umk_cadbury_oreo", name: "Cadbury Dairy Milk Oreo 95g", price: 48, aisle: "Sweets & chocolate" },
  { id: "cf_umk_aero_milk", name: "Aero Milk Chocolate Slab", price: 44, aisle: "Sweets & chocolate" },
  { id: "cf_umk_bonjuks_drumstick", name: "Bonjuks Crunchy Drumstick", price: 54, aisle: "Sweets & chocolate" },
  { id: "cf_umk_beacon_damascus", name: "Beacon Damascus Nougat", price: 43, aisle: "Sweets & chocolate" },
  { id: "cf_umk_maynards_jelly_jerseys", name: "Maynards Jelly Jerseys 100g", price: 43, aisle: "Sweets & chocolate", description: "Durban North was running this at 40% off. The undiscounted shelf price is used here." },
  { id: "cf_umk_fini_rollers", name: "Fini Rollers Sour Strawberry 20g", price: 18.5, aisle: "Sweets & chocolate" },
  { id: "cf_umk_stimorol_wild_cherry", name: "Stimorol Wild Cherry 10s", price: 20, aisle: "Sweets & chocolate" },
];

const CHILLED_TREATS: Item[] = [
  { id: "cf_umk_ola_paddle_pop_rainbow", name: "Ola Paddle Pop Rainbow Caramel", price: 21.5, aisle: "Chilled treats" },
  { id: "cf_umk_ola_caramel_pie", name: "Ola Caramel Pie 70ml Ice Cream", price: 24, aisle: "Chilled treats" },
  { id: "cf_umk_fun_part_waffle_cones", name: "Just The Fun Part Waffle Cones Milk Choc & Pistachio", price: 153.5, aisle: "Chilled treats" },
];

const FROZEN: Item[] = [
  { id: "cf_umk_paddle_pop_tube", name: "Paddle Pop Tube Raspberry & Pineapple 90ml", price: 30, aisle: "Frozen" },
  { id: "cf_umk_natures_finest_chips", name: "Natures Finest Frozen Chips 10mm Straight Cut", price: 103.5, aisle: "Frozen" },
  { id: "cf_umk_bluff_boerewors", name: "Bluff Meat Supply Boerewors 500g", price: 118, aisle: "Frozen" },
];

const PANTRY: Item[] = [
  { id: "cf_umk_indomie_hot_spicy", name: "Indomie Instant Noodles Hot & Spicy", price: 14.5, aisle: "Pantry" },
  { id: "cf_umk_samyang_carbonara", name: "Samyang Carbonara Hot Chicken Ramen", price: 64, aisle: "Pantry" },
  { id: "cf_umk_koo_baked_beans", name: "Koo Baked Beans In Tomato Sauce", price: 37, aisle: "Pantry" },
  { id: "cf_umk_cremora", name: "Nestle Cremora Original 125g", price: 32, aisle: "Pantry" },
];

/** Forecourt staples. All indicative. */
const GROCERIES: Item[] = [
  { id: "cf_umk_milk_1l", name: "Full cream milk 1L", price: 26, aisle: "Groceries", description: GUESS },
  { id: "cf_umk_bread_white", name: "White bread loaf", price: 23, aisle: "Groceries", description: GUESS },
  { id: "cf_umk_bread_brown", name: "Brown bread loaf", price: 23, aisle: "Groceries", description: GUESS },
  { id: "cf_umk_eggs_6", name: "Eggs (6)", price: 32, aisle: "Groceries", description: GUESS },
  { id: "cf_umk_sugar_1kg", name: "White sugar 1kg", price: 34, aisle: "Groceries", description: GUESS },
];

const HOUSEHOLD: Item[] = [
  { id: "cf_umk_kitten_soft", name: "Kitten Soft Toilet Paper 2-Ply 4s", price: 35.5, aisle: "Household" },
  { id: "cf_umk_lion_matches", name: "Lion Match Box Single", price: 3.5, aisle: "Household" },
  { id: "cf_umk_ice_cup", name: "Ice Cup 500ml With Lid and Straw", price: 12.5, aisle: "Household" },
  { id: "cf_umk_lighter", name: "Disposable lighter", price: 15, aisle: "Household", description: GUESS },
];

const PERSONAL_CARE: Item[] = [
  { id: "cf_umk_vaseline_blue_seal", name: "Vaseline Blue Seal Original", price: 49, aisle: "Personal care" },
  { id: "cf_umk_dettol_fresh_bar", name: "Dettol Fresh Bar 175g", price: 35.5, aisle: "Personal care" },
  { id: "cf_umk_white_glo_toothpaste", name: "White Glo Toothpaste Fresh Breath", price: 38.5, aisle: "Personal care" },
];

const HEALTH: Item[] = [
  { id: "cf_umk_painblok_24", name: "Painblok Tablets 24s", price: 45.5, aisle: "Health & beauty" },
  { id: "cf_umk_disprin_regular", name: "Disprin Regular Strength Tablets", price: 50, aisle: "Health & beauty" },
  { id: "cf_umk_vicks_vaporub", name: "Vicks VapoRub Xtra Strong 10g", price: 30.5, aisle: "Health & beauty" },
  { id: "cf_umk_halls_extra_strong", name: "Halls Extra Strong Lozenges 10s", price: 20, aisle: "Health & beauty" },
  { id: "cf_umk_hiv_test_kit", name: "CliniHealth HIV Test Kit Singles", price: 38.99, aisle: "Health & beauty" },
];

const TOBACCO: Item[] = [
  { id: "cf_umk_ocb_premium_slim", name: "OCB Premium Slim Rolling Papers & Tips", price: 32, aisle: "Tobacco", description: PRICE_UNREAD },
  { id: "cf_umk_cigarettes_20s", name: "Cigarettes 20s", price: 55, aisle: "Tobacco", description: GUESS },
];

const ITEMS: Item[] = [
  ...FAST_FOOD,
  ...READY_MEALS,
  ...BAKERY,
  ...FRESH_PRODUCE,
  ...BEVERAGES,
  ...SNACKS,
  ...SWEETS,
  ...CHILLED_TREATS,
  ...FROZEN,
  ...PANTRY,
  ...GROCERIES,
  ...HOUSEHOLD,
  ...PERSONAL_CARE,
  ...HEALTH,
  ...TOBACCO,
];

const PROPOSAL_NOTE =
  "Proposal storefront for " + BUSINESS_NAME + ". The store has not agreed to supply and no card may be " +
  "charged. Prices are read off this branch's Uber Eats listing, or indicative where marked, and were not " +
  "confirmed by the merchant.";

async function main() {
  const duplicates = ITEMS.map((i) => i.id).filter((id, idx, all) => all.indexOf(id) !== idx);
  if (duplicates.length) throw new Error("duplicate product ids: " + duplicates.join(", "));

  await prisma.user.upsert({
    where: { id: USER_ID },
    update: { name: BUSINESS_NAME, address: PICKUP },
    create: {
      id: USER_ID,
      email: EMAIL,
      name: BUSINESS_NAME,
      phone: PHONE,
      role: "VENDOR",
      address: PICKUP,
    },
  });

  const vendor = await prisma.vendor.upsert({
    where: { id: VENDOR_ID },
    update: {
      businessName: BUSINESS_NAME,
      proposalOnly: true,
      approvalStatus: "APPROVED",
      proposalNote: PROPOSAL_NOTE,
    },
    create: {
      id: VENDOR_ID,
      userId: USER_ID,
      businessName: BUSINESS_NAME,
      services: ["GROCERY", "DELIVERY"],
      // Approved so the storefront is visible; proposalOnly blocks the money.
      approvalStatus: "APPROVED",
      approvalNote: "Proposal storefront, approved for demonstration only.",
      proposalOnly: true,
      proposalNote: PROPOSAL_NOTE,
    },
  });

  for (const item of ITEMS) {
    const data = {
      name: item.name,
      price: item.price,
      description: item.description ?? null,
      // No product imagery: those photographs belong to Uber Eats and the brands.
      imageUrl: null,
      aisle: item.aisle,
      servedHot: Boolean(item.hot),
      priceConfirmed: false,
      available: true,
    };
    await prisma.product.upsert({
      where: { id: item.id },
      update: data,
      // category stays "grocery" on every row: commerceType maps it to a GROCERY
      // basket, which is what makes checkout work. The aisle above is navigation
      // only and never belongs in category.
      create: { id: item.id, vendorId: vendor.id, category: "grocery", ...data },
    });
  }

  const aisles = [...new Set(ITEMS.map((i) => i.aisle))];
  console.log(vendor.businessName + ": " + ITEMS.length + " items across " + aisles.join(", "));

  console.log("\nCityFuel has not agreed to supply anything - proposalOnly blocks every charge");
  console.log("prices are this branch's Uber Eats listing prices or marked guesses - none confirmed at the till");
  console.log("pickup point is the Durban North suburb, not the shop door - confirm before dispatch");
}

await main();
