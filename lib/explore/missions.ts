/**
 * Outcomes, not stores.
 *
 * Two entry points that need no knowledge of NOWWW's categories:
 *
 *   "I need…"   a plain-words starting point that lands in the right category
 *   missions     one goal that spans several kinds of business - a braai needs
 *                meat, groceries, ice, drinks and firewood, not a single shop
 *
 * A mission lists the steps it would take and hands the whole goal to Noah,
 * which already reasons across the catalogue, rides and parcels. It does not
 * pretend to assemble a basket from merchants that do not exist.
 */

export type Need = { id: string; label: string; categoryId: string; subcategoryId?: string; icon: string };

export const NEEDS: Need[] = [
  { id: "eat", label: "Something to eat", categoryId: "food-drink", icon: "Sandwich" },
  { id: "groceries", label: "Groceries", categoryId: "grocery", icon: "ShoppingBasket" },
  { id: "car", label: "Something for my car", categoryId: "automotive", icon: "Car" },
  { id: "pharmacy", label: "Medicine or pharmacy", categoryId: "pharmacy", icon: "Pill" },
  { id: "gift", label: "A gift", categoryId: "flowers-gifts", icon: "Gift" },
  { id: "delivered", label: "Something delivered", categoryId: "mobility", subcategoryId: "courier", icon: "Package" },
  { id: "go", label: "Somewhere to go", categoryId: "things-to-do", icon: "Ticket" },
  { id: "home", label: "Help at home", categoryId: "services", icon: "Wrench" },
  { id: "now", label: "Help right now", categoryId: "safety", icon: "ShieldAlert" },
];

export type MissionStep = { label: string; categoryId: string; subcategoryId?: string };

export type Mission = {
  id: string;
  title: string;
  blurb: string;
  icon: string;
  steps: MissionStep[];
  /** What Noah is asked, in the customer's own kind of words. */
  prompt: string;
};

export const MISSIONS: Mission[] = [
  {
    id: "braai",
    title: "Hosting a braai",
    blurb: "Meat, sides, drinks, ice and firewood",
    icon: "Flame",
    steps: [
      { label: "Meat", categoryId: "fresh-produce", subcategoryId: "butchers" },
      { label: "Groceries", categoryId: "grocery" },
      { label: "Drinks & ice", categoryId: "grocery", subcategoryId: "drinks" },
      { label: "Firewood", categoryId: "home", subcategoryId: "braai" },
      { label: "Delivery", categoryId: "mobility" },
    ],
    prompt: "I'm hosting a braai tonight. Help me get the meat, sides, drinks, ice and firelighters.",
  },
  {
    id: "date-night",
    title: "Date night",
    blurb: "Dinner, flowers and a ride",
    icon: "Flower2",
    steps: [
      { label: "Dinner", categoryId: "food-drink", subcategoryId: "restaurants" },
      { label: "Flowers", categoryId: "flowers-gifts", subcategoryId: "flowers" },
      { label: "A ride", categoryId: "mobility", subcategoryId: "ride" },
    ],
    prompt: "Plan a date night for tonight: dinner, something sweet and a ride there.",
  },
  {
    id: "birthday",
    title: "Birthday tonight",
    blurb: "Cake, a gift and something to celebrate with",
    icon: "PartyPopper",
    steps: [
      { label: "Cake & treats", categoryId: "food-drink", subcategoryId: "desserts" },
      { label: "A gift", categoryId: "flowers-gifts" },
      { label: "Drinks", categoryId: "grocery", subcategoryId: "drinks" },
    ],
    prompt: "It's a birthday tonight. Help me get something sweet, a gift and drinks.",
  },
  {
    id: "car-trouble",
    title: "Car trouble",
    blurb: "Battery, roadside help or a tow",
    icon: "BatteryWarning",
    steps: [
      { label: "Battery", categoryId: "automotive", subcategoryId: "battery" },
      { label: "Roadside help", categoryId: "automotive", subcategoryId: "roadside" },
      { label: "Tow truck", categoryId: "automotive", subcategoryId: "tow" },
      { label: "Mechanic", categoryId: "automotive", subcategoryId: "mechanics" },
    ],
    prompt: "My car won't start. What are my options?",
  },
];
