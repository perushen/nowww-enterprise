import type { Aisle } from "@/lib/aisles";

/**
 * What NOWWW covers, organised the way a person thinks about their day.
 *
 * The architecture is deliberately comprehensive and the interface deliberately
 * is not: everything lives here, and lib/explore/moment.ts decides the handful
 * worth showing first. A category with no merchant yet still exists, so it can
 * say so honestly and offer the next best thing, rather than vanishing and
 * making NOWWW look narrower than it is.
 *
 * Membership is derived from what merchants actually stock, never assigned by
 * hand: a merchant appears in Fast Food because it lists fast food.
 */

/**
 * How a category's merchants are best presented. One design system, four
 * emphases, because a tow truck and a supermarket answer different questions.
 */
export type ListingKind =
  | "commerce" // products and fulfilment: food, grocery, fashion, pharmacy
  | "service" // services and availability: mechanics, cleaners, clinics
  | "location" // a place and an experience: restaurants, hotels, gyms
  | "urgent"; // availability and direct action: towing, security

export type Subcategory = {
  id: string;
  label: string;
  /** lucide-react icon name. */
  icon: string;
  /** Words in a product's name or description that place it here. */
  keywords: string[];
  /** Aisles whose products belong here. */
  aisles?: Aisle[];
};

export type Category = {
  id: string;
  label: string;
  /** Plain-words line under the category name. */
  blurb: string;
  icon: string;
  kind: ListingKind;
  /** Search prompt inside the category, in the category's own terms. */
  searchPlaceholder: string;
  /** Aisles whose products place a merchant in this category. */
  aisles: Aisle[];
  /**
   * Aisles a product may sit in for its own words to place it here. A cooking
   * oil in Pantry says "oil" but is not a car part, and a KFC Popcorn Chicken is
   * not a snack. Without this, a category with aisles takes keyword matches from
   * any aisle except hot food, and one without aisles takes them only from
   * products no grocery aisle claims.
   */
  keywordAisles?: Aisle[];
  /** Merchant service types that place a merchant here without products. */
  services?: string[];
  subcategories: Subcategory[];
  /**
   * Existing NOWWW journeys this category leads to directly, for categories
   * that are a capability rather than a shop - rides and parcels need no
   * merchant to be real.
   */
  journeys?: Array<{ label: string; href: string; icon: string }>;
  /** Said plainly on the category page for regulated goods and services. */
  notice?: string;
};

export const CATEGORIES: Category[] = [
  {
    id: "food-drink",
    label: "Food & Drink",
    blurb: "Meals, takeaways, coffee and treats",
    icon: "Sandwich",
    kind: "commerce",
    searchPlaceholder: "What are you craving?",
    aisles: ["Fast food", "Ready meals"],
    keywordAisles: ["Fast food", "Ready meals", "Bakery", "Beverages", "Chilled treats"],
    subcategories: [
      { id: "fast-food", label: "Fast Food", icon: "Sandwich", keywords: ["burger", "chicken", "chips", "strips", "wings", "zinger", "streetwise", "wrap", "pizza", "boerewors", "bucket", "krusher"], aisles: ["Fast food"] },
      { id: "breakfast", label: "Breakfast", icon: "Croissant", keywords: ["breakfast", "brekkie", "muffin", "egg", "early bird", "sunrise"] },
      { id: "cafes", label: "Cafés", icon: "Coffee", keywords: ["coffee", "cappuccino", "americano", "latte", "espresso", "tea"] },
      { id: "restaurants", label: "Restaurants", icon: "UtensilsCrossed", keywords: ["curry", "breyani", "bunny", "roti", "dhal", "samoosa"] },
      { id: "bakeries", label: "Bakeries", icon: "Croissant", keywords: ["pie", "pasty", "roll", "muffin"] },
      { id: "desserts", label: "Desserts", icon: "Cake", keywords: ["sundae", "doughnut", "krusher", "ice cream", "cone"] },
      { id: "healthy", label: "Healthy Eating", icon: "Leaf", keywords: ["salad", "grilled", "wrap", "protein"] },
      { id: "ready-meals", label: "Ready Meals", icon: "Soup", keywords: ["pie", "ready meal"], aisles: ["Ready meals"] },
    ],
  },
  {
    id: "grocery",
    label: "Grocery",
    blurb: "Supermarkets, convenience and household",
    icon: "ShoppingBasket",
    kind: "commerce",
    searchPlaceholder: "Search milk, bread, snacks…",
    aisles: ["Groceries", "Pantry", "Dairy & eggs", "Deli", "Beverages", "Snacks", "Sweets & chocolate", "Chilled treats", "Frozen", "Household", "Bakery"],
    subcategories: [
      { id: "convenience", label: "Convenience", icon: "Store", keywords: ["milk", "bread", "eggs", "sugar"], aisles: ["Groceries", "Dairy & eggs", "Deli"] },
      { id: "drinks", label: "Drinks", icon: "Wine", keywords: ["water", "coke", "cola", "juice", "energy", "sanpellegrino", "soft drink"], aisles: ["Beverages"] },
      { id: "snacks", label: "Snacks", icon: "Popcorn", keywords: ["crisps", "chips", "popcorn", "biltong", "nuts", "almonds"], aisles: ["Snacks", "Sweets & chocolate"] },
      { id: "pantry", label: "Pantry", icon: "Soup", keywords: ["beans", "noodles", "sugar", "cremora"], aisles: ["Pantry"] },
      { id: "frozen", label: "Frozen & Chilled", icon: "Snowflake", keywords: ["frozen", "ice", "paddle pop"], aisles: ["Frozen", "Chilled treats"] },
      { id: "household", label: "Household", icon: "Sofa", keywords: ["toilet paper", "matches", "firelighters", "ice cup"], aisles: ["Household"] },
      { id: "baby", label: "Baby", icon: "Baby", keywords: ["baby", "nappies", "formula", "wipes"] },
    ],
  },
  {
    id: "fresh-produce",
    label: "Fresh Produce",
    blurb: "Fruit, vegetables, meat and seafood",
    icon: "Carrot",
    kind: "commerce",
    searchPlaceholder: "Search fruit, vegetables, meat…",
    aisles: ["Fresh produce", "Butchery"],
    keywordAisles: ["Fresh produce", "Butchery", "Frozen"],
    subcategories: [
      { id: "vegetables", label: "Vegetables", icon: "Carrot", keywords: ["onion", "potato", "tomato", "carrot", "vegetable"], aisles: ["Fresh produce"] },
      { id: "fruit", label: "Fruit", icon: "Apple", keywords: ["apple", "banana", "avocado", "orange", "fruit"] },
      { id: "butchers", label: "Butchers", icon: "Beef", keywords: ["boerewors", "steak", "chops", "mince", "chicken"], aisles: ["Butchery"] },
      { id: "seafood", label: "Seafood", icon: "Fish", keywords: ["fish", "prawn", "calamari", "hake"] },
      { id: "bakeries", label: "Bakeries", icon: "Croissant", keywords: ["bread", "roll", "loaf"] },
      { id: "markets", label: "Markets", icon: "Leaf", keywords: ["organic", "farm", "market"] },
    ],
  },
  {
    id: "automotive",
    label: "Automotive",
    blurb: "Fuel, parts, tyres and roadside help",
    icon: "Car",
    kind: "service",
    searchPlaceholder: "What does your car need?",
    aisles: [],
    subcategories: [
      { id: "battery", label: "Battery", icon: "BatteryWarning", keywords: ["battery", "jump start"] },
      { id: "tyres", label: "Tyres", icon: "Car", keywords: ["tyre", "tire", "puncture", "wheel alignment"] },
      { id: "roadside", label: "Roadside", icon: "Truck", keywords: ["roadside", "breakdown"] },
      { id: "tow", label: "Tow Truck", icon: "Truck", keywords: ["tow", "towing"] },
      { id: "mechanics", label: "Mechanics", icon: "Wrench", keywords: ["mechanic", "service", "diagnostic", "brake"] },
      { id: "fuel", label: "Fuel", icon: "Fuel", keywords: ["fuel", "petrol", "diesel"] },
      { id: "parts", label: "Parts", icon: "Wrench", keywords: ["brake pads", "oil", "filter", "wiper", "parts"] },
      { id: "car-wash", label: "Car Wash", icon: "Sparkles", keywords: ["car wash", "valet"] },
    ],
  },
  {
    id: "pharmacy",
    label: "Pharmacy",
    blurb: "Everyday health, first aid and personal care",
    icon: "Pill",
    kind: "commerce",
    searchPlaceholder: "Search pharmacy essentials…",
    aisles: ["Health & beauty", "Personal care"],
    keywordAisles: ["Health & beauty", "Personal care", "Groceries"],
    notice:
      "General health products only. Scheduled and prescription medicines are dispensed by a pharmacist and cannot be added to a basket here. For medical advice, speak to a pharmacist or doctor.",
    subcategories: [
      { id: "everyday-health", label: "Everyday Health", icon: "Pill", keywords: ["painblok", "disprin", "panado", "pain", "tablets"], aisles: ["Health & beauty"] },
      { id: "cold-flu", label: "Cold & Flu", icon: "Snowflake", keywords: ["vicks", "halls", "lozenges", "cold", "flu"] },
      { id: "first-aid", label: "First Aid", icon: "HeartPulse", keywords: ["plaster", "bandage", "antiseptic", "first aid"] },
      { id: "personal-care", label: "Personal Care", icon: "Sparkles", keywords: ["vaseline", "dettol", "toothpaste", "soap", "deodorant"], aisles: ["Personal care"] },
      { id: "baby", label: "Baby", icon: "Baby", keywords: ["baby", "nappies", "formula"] },
      { id: "vitamins", label: "Vitamins & Wellness", icon: "Leaf", keywords: ["vitamin", "protein", "usn", "supplement"] },
    ],
  },
  {
    id: "health",
    label: "Health & Wellbeing",
    blurb: "Clinics, dentists, fitness and wellness",
    icon: "HeartPulse",
    kind: "service",
    searchPlaceholder: "What are you looking for?",
    aisles: [],
    notice: "NOWWW helps you find and book providers. It does not give medical advice.",
    subcategories: [
      { id: "clinics", label: "Clinics & Doctors", icon: "Stethoscope", keywords: ["clinic", "doctor", "gp"] },
      { id: "dentists", label: "Dentists", icon: "Stethoscope", keywords: ["dentist", "dental"] },
      { id: "physio", label: "Physiotherapy", icon: "HeartPulse", keywords: ["physio", "physiotherapy"] },
      { id: "optometry", label: "Optometry", icon: "Sparkles", keywords: ["optometrist", "glasses", "eye test"] },
      { id: "fitness", label: "Gyms & Fitness", icon: "Dumbbell", keywords: ["gym", "fitness", "trainer"] },
      { id: "wellness", label: "Wellness", icon: "Leaf", keywords: ["wellness", "nutrition", "massage"] },
    ],
  },
  {
    id: "beauty",
    label: "Beauty",
    blurb: "Hair, nails, skincare and spas",
    icon: "Scissors",
    kind: "service",
    searchPlaceholder: "Search hair, nails, skincare…",
    keywordAisles: ["Personal care", "Health & beauty"],
    aisles: [],
    services: ["BEAUTY"],
    subcategories: [
      { id: "hair", label: "Hair", icon: "Scissors", keywords: ["hair", "salon"] },
      { id: "barbers", label: "Barbers", icon: "Scissors", keywords: ["barber", "fade", "shave"] },
      { id: "nails", label: "Nails", icon: "Sparkles", keywords: ["nails", "manicure", "pedicure"] },
      { id: "skincare", label: "Skincare", icon: "Sparkles", keywords: ["skincare", "facial", "serum"] },
      { id: "spas", label: "Spas", icon: "Leaf", keywords: ["spa", "massage"] },
      { id: "makeup", label: "Makeup", icon: "Sparkles", keywords: ["makeup", "lipstick", "foundation"] },
    ],
  },
  {
    id: "fashion",
    label: "Fashion",
    blurb: "Clothing, footwear and accessories",
    icon: "Shirt",
    kind: "commerce",
    searchPlaceholder: "Search clothing, shoes…",
    aisles: [],
    services: ["FASHION"],
    subcategories: [
      { id: "clothing", label: "Clothing", icon: "Shirt", keywords: ["shirt", "dress", "jeans", "jacket"] },
      { id: "footwear", label: "Footwear", icon: "Shirt", keywords: ["shoes", "sneakers", "boots"] },
      { id: "sportswear", label: "Sportswear", icon: "Dumbbell", keywords: ["sportswear", "gym wear"] },
      { id: "accessories", label: "Accessories", icon: "Sparkles", keywords: ["bag", "watch", "sunglasses"] },
      { id: "jewellery", label: "Jewellery", icon: "Gift", keywords: ["ring", "necklace", "earrings"] },
    ],
  },
  {
    id: "electronics",
    label: "Electronics",
    blurb: "Phones, computing, gaming and repairs",
    icon: "Smartphone",
    kind: "commerce",
    searchPlaceholder: "Search phones, chargers, gaming…",
    aisles: [],
    subcategories: [
      { id: "phones", label: "Phones", icon: "Smartphone", keywords: ["phone", "iphone", "samsung", "charger", "cable"] },
      { id: "computing", label: "Computing", icon: "Laptop", keywords: ["laptop", "mouse", "keyboard"] },
      { id: "gaming", label: "Gaming", icon: "Laptop", keywords: ["playstation", "xbox", "controller", "gaming"] },
      { id: "appliances", label: "Appliances", icon: "Sofa", keywords: ["kettle", "toaster", "microwave"] },
      { id: "repairs", label: "Repairs", icon: "Wrench", keywords: ["screen repair", "repair"] },
    ],
  },
  {
    id: "home",
    label: "Home",
    blurb: "Hardware, homeware and garden",
    icon: "Sofa",
    kind: "commerce",
    searchPlaceholder: "Search hardware, homeware…",
    keywordAisles: ["Household"],
    aisles: [],
    subcategories: [
      { id: "hardware", label: "Hardware", icon: "Hammer", keywords: ["drill", "screws", "paint", "hardware"] },
      { id: "homeware", label: "Homeware", icon: "Sofa", keywords: ["homeware", "bedding", "towel"] },
      { id: "furniture", label: "Furniture", icon: "Sofa", keywords: ["chair", "table", "couch"] },
      { id: "garden", label: "Garden", icon: "Leaf", keywords: ["garden", "plants", "compost"] },
      { id: "braai", label: "Braai", icon: "Flame", keywords: ["charcoal", "firelighters", "firewood", "braai"] },
    ],
  },
  {
    id: "services",
    label: "Services",
    blurb: "Cleaning, plumbing, electrical and more",
    icon: "Wrench",
    kind: "service",
    searchPlaceholder: "What do you need done?",
    aisles: [],
    subcategories: [
      { id: "cleaning", label: "Cleaning", icon: "Sparkles", keywords: ["cleaning", "cleaner", "domestic"] },
      { id: "plumbing", label: "Plumbing", icon: "Wrench", keywords: ["plumber", "leak", "geyser"] },
      { id: "electrical", label: "Electrical", icon: "Wrench", keywords: ["electrician", "wiring", "power"] },
      { id: "handyman", label: "Handyman", icon: "Hammer", keywords: ["handyman", "fix", "install"] },
      { id: "laundry", label: "Laundry", icon: "Shirt", keywords: ["laundry", "dry cleaning"] },
      { id: "printing", label: "Printing", icon: "Package", keywords: ["printing", "print", "copies"] },
    ],
  },
  {
    id: "flowers-gifts",
    label: "Flowers & Gifts",
    blurb: "Flowers, gift boxes and celebrations",
    icon: "Flower2",
    kind: "commerce",
    searchPlaceholder: "Search flowers, gifts…",
    keywordAisles: ["Sweets & chocolate", "Snacks", "Bakery", "Household"],
    aisles: [],
    subcategories: [
      { id: "flowers", label: "Flowers", icon: "Flower2", keywords: ["flowers", "bouquet", "roses"] },
      { id: "chocolates", label: "Chocolates", icon: "Gift", keywords: ["chocolate", "dairy milk", "aero", "twix"] },
      { id: "gift-boxes", label: "Gift Boxes", icon: "Gift", keywords: ["gift", "hamper"] },
      { id: "celebrations", label: "Celebrations", icon: "PartyPopper", keywords: ["cake", "balloons", "birthday"] },
    ],
  },
  {
    id: "travel",
    label: "Travel",
    blurb: "Flights, hotels, car rental and transfers",
    icon: "Plane",
    kind: "location",
    searchPlaceholder: "Where are you going?",
    aisles: [],
    services: ["HOTEL", "FLIGHT"],
    subcategories: [
      { id: "flights", label: "Flights", icon: "Plane", keywords: ["flight", "airline"] },
      { id: "hotels", label: "Hotels", icon: "Hotel", keywords: ["hotel", "stay", "accommodation"] },
      { id: "car-rental", label: "Car Rental", icon: "CarFront", keywords: ["car rental", "hire"] },
      { id: "transfers", label: "Transfers", icon: "Car", keywords: ["transfer", "shuttle", "airport"] },
    ],
  },
  {
    id: "things-to-do",
    label: "Things To Do",
    blurb: "Events, entertainment and nights out",
    icon: "Ticket",
    kind: "location",
    searchPlaceholder: "What's happening near you?",
    aisles: [],
    subcategories: [
      { id: "events", label: "Events", icon: "Ticket", keywords: ["event", "concert", "show"] },
      { id: "entertainment", label: "Entertainment", icon: "Popcorn", keywords: ["movie", "cinema", "bowling"] },
      { id: "family", label: "Family", icon: "Baby", keywords: ["kids", "family", "park"] },
      { id: "nightlife", label: "Nightlife", icon: "Wine", keywords: ["bar", "club", "pub"] },
    ],
  },
  {
    id: "mobility",
    label: "Mobility",
    blurb: "Rides, couriers and parcels",
    icon: "Bike",
    kind: "service",
    searchPlaceholder: "Where to?",
    aisles: [],
    journeys: [
      { label: "Get a ride", href: "/ride", icon: "Car" },
      { label: "Send a parcel", href: "/delivery", icon: "Package" },
    ],
    subcategories: [
      { id: "ride", label: "Ride", icon: "Car", keywords: ["ride", "lift", "taxi"] },
      { id: "courier", label: "Courier", icon: "Package", keywords: ["courier", "parcel", "send"] },
    ],
  },
  {
    id: "safety",
    label: "Safety & Assistance",
    blurb: "Emergency numbers and private assistance",
    icon: "ShieldAlert",
    kind: "urgent",
    searchPlaceholder: "What help do you need?",
    aisles: [],
    notice:
      "Private security and roadside providers listed here are commercial services, not emergency response.",
    subcategories: [
      { id: "security", label: "Security", icon: "ShieldAlert", keywords: ["security", "armed response", "guard"] },
      { id: "roadside", label: "Roadside Assistance", icon: "Truck", keywords: ["roadside", "tow", "breakdown"] },
    ],
  },
];

export function categoryById(id: string | null | undefined) {
  return CATEGORIES.find((c) => c.id === id) ?? null;
}

export function subcategoryOf(category: Category, id: string | null | undefined) {
  return category.subcategories.find((s) => s.id === id) ?? null;
}

/** Old /category/[type] URLs keep working by landing on their new home. */
export const LEGACY_CATEGORY: Record<string, string> = {
  GROCERY: "grocery",
  LIQUOR: "grocery",
  FASHION: "fashion",
  BEAUTY: "beauty",
  PHARMACY: "pharmacy",
  DELIVERY: "mobility",
};
