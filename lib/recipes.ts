/**
 * Noah's recipe library: the dishes Noah can plan from a sentence, with what
 * each needs per person and how to make it.
 *
 * General cooking knowledge, labelled as such wherever it is shown. Nothing
 * here is a product, a price or a store: lib/meal-plans.ts matches these lines
 * against what NOWWW actually lists, and says plainly what it could not find.
 *
 * Quantities are per person, in kilograms, litres or items, and are meant to
 * be generous rather than exact: a plan that runs out is worse than one with a
 * little left over. Spices, sauces and staples are one pack whatever the size
 * of the group.
 *
 * Pure data and functions. No database, no framework, no network.
 */

export type Unit = "kg" | "each" | "litre";

export type Ingredient = {
  /** What the customer reads: "Beef mince". */
  item: string;
  /** Words that find it in a product name, most specific first. */
  search: string[];
  /** Words that rule a match out: "tomatoes" must not match "tomato sauce". */
  exclude?: string[];
  /** Attributes whose explicit presence is required, rather than inferred. */
  requiredWords?: string[];
  unit: Unit;
  /** How much per person, in `unit`. */
  perPerson?: number;
  /** A fixed amount whatever the group size, such as one jar of masala. */
  fixed?: number;
  /** A meat line: halaal matters here. */
  meat?: boolean;
  /** Nice to have; its absence is mentioned more lightly. */
  optional?: boolean;
};

export type Protein = "mutton" | "chicken" | "beans" | "lamb" | "beef";

export type RecipeOptions = {
  halaal: boolean;
  dessert: boolean;
  /** Chosen from the customer's words, or the recipe's own default. */
  protein: Protein;
  /** True when the customer named the protein, rather than the recipe choosing. */
  proteinNamed?: boolean;
  accompaniment?: "rice" | "bread" | "bunny";
  meatCut?: "curry_pieces" | "leg";
  braaiMeats?: Array<"boerewors" | "mutton_chops" | "lamb_chops" | "chicken" | "steak">;
  braaiSides?: Array<"pap" | "rolls" | "potato_salad" | "green_salad" | "chakalaka">;
  dessertChoice?: "ice_cream" | "malva" | "none";
  /** Explicit customer wording, including flavours the catalogue does not carry. */
  iceCreamFlavour?: string;
};

export type Recipe = {
  id: string;
  /** The dish in plain words, used in titles: "Chicken curry". */
  name: (o: RecipeOptions) => string;
  /** Words that name this dish in a customer's message. */
  match: RegExp;
  /**
   * Planned without any cooking words: "braai tonight" is always a braai to
   * shop for. A takeaway dish ("a bunny chow") needs "make", "for 4" or
   * similar, because a customer may want to buy one ready made.
   */
  alwaysPlan?: boolean;
  course: "main" | "dessert" | "breakfast";
  /** The protein used when the customer does not say. */
  defaultProtein?: Protein;
  /** The proteins this dish is made with; another named one is ignored. */
  proteins?: Protein[];
  prepMinutes: number;
  cookMinutes: number;
  /** Option-sensitive estimates; no supplier/delivery-time promise. */
  timing?: (o: RecipeOptions) => { prepMinutes: number; cookMinutes: number };
  ingredients: (o: RecipeOptions) => Ingredient[];
  steps: (people: number, o: RecipeOptions) => string[];
};

// ------------------------------------------------------------- shared lines

const EXCLUDE_TINNED = ["sauce", "paste", "puree", "purée", "chopped", "tinned", "peeled", "can", "cherry", "sundried", "sun-dried", "soup", "cocktail", "juice"];
/** Never raw chicken: cooked, ready-made, processed or flavoured. */
const EXCLUDE_CHICKEN = ["stock", "spice", "nugget", "nuggets", "flavour", "flavoured", "noodle", "noodles", "soup", "pie", "polony", "viennas", "crisps", "chips", "strips", "wings", "popcorn", "burger", "wrap", "pieces & chips", "liver", "livers", "rotisserie", "roast", "cooked", "ready", "meal", "mayo", "sandwich", "smoked", "crumbed", "butter chicken"];

const onions = (perPerson = 0.08): Ingredient => ({ item: "Onions", search: ["onions", "onion"], exclude: ["soup", "powder", "spring", "rings", "flavour", "salt"], unit: "kg", perPerson });
const potatoes = (perPerson = 0.2): Ingredient => ({ item: "Potatoes", search: ["potatoes", "potato"], exclude: ["chips", "crisps", "sweet", "salad", "wedges", "frozen", "mash", "bake"], unit: "kg", perPerson });
const tomatoes = (perPerson = 0.1): Ingredient => ({ item: "Tomatoes", search: ["tomatoes", "tomato"], exclude: EXCLUDE_TINNED, unit: "kg", perPerson });
const tinnedTomatoes = (perPerson = 0.1): Ingredient => ({ item: "Tinned chopped tomatoes", search: ["chopped tomatoes", "peeled tomatoes", "tinned tomatoes", "tomato and onion mix"], unit: "kg", perPerson });
const tomatoPaste: Ingredient = { item: "Tomato paste", search: ["tomato paste", "tomato puree"], unit: "each", fixed: 1 };
const carrots = (perPerson = 0.08, optional = false): Ingredient => ({ item: "Carrots", search: ["carrots", "carrot"], exclude: ["cake", "juice", "baby food"], unit: "kg", perPerson, optional });
const gingerGarlic: Ingredient = { item: "Ginger and garlic", search: ["ginger and garlic", "ginger & garlic", "crushed garlic", "garlic"], exclude: ["bread", "salt", "sauce", "butter", "roll"], unit: "each", fixed: 1 };
const garlic: Ingredient = { item: "Garlic", search: ["crushed garlic", "garlic"], exclude: ["bread", "salt", "sauce", "butter", "roll"], unit: "each", fixed: 1 };
const oil: Ingredient = { item: "Cooking oil", search: ["sunflower oil", "cooking oil", "canola oil", "oil"], exclude: ["olive", "engine", "baby", "spray", "motor"], unit: "each", fixed: 1 };
const butter: Ingredient = { item: "Butter", search: ["butter"], exclude: ["peanut", "chicken", "beans", "biscuits", "cookies", "garlic", "spread", "milk"], unit: "each", fixed: 1 };
const milk = (perPerson = 0.1): Ingredient => ({ item: "Milk", search: ["full cream milk", "fresh milk", "milk"], exclude: ["chocolate", "condensed", "evaporated", "powder", "tart", "stout", "coconut", "almond", "oat", "soy", "flavoured", "maas"], unit: "litre", perPerson });
const eggs = (count: number, fixed = true): Ingredient => ({ item: "Eggs", search: ["large eggs", "eggs", "egg"], exclude: ["noodle", "noodles", "mayonnaise", "mayo", "easter", "chocolate"], unit: "each", ...(fixed ? { fixed: count } : { perPerson: count }) });
const flour: Ingredient = { item: "Cake flour", search: ["cake flour", "flour"], exclude: ["bread flour", "self-raising", "self raising", "maize", "corn"], unit: "each", fixed: 1 };
const cheese = (perPerson = 0.04): Ingredient => ({ item: "Cheddar cheese", search: ["cheddar", "gouda", "cheese"], exclude: ["cream cheese", "cottage", "feta", "spread", "slices", "puffs", "curls", "sauce", "macaroni", "naks", "flavour", "griller", "grillers"], unit: "kg", perPerson });
const stock: Ingredient = { item: "Stock", search: ["stock cubes", "stock pot", "liquid stock", "stock"], unit: "each", fixed: 1 };
const rice = (perPerson = 0.08): Ingredient => ({ item: "Rice", search: ["white rice", "long grain rice", "rice"], exclude: ["basmati", "cakes", "krispies", "pudding", "brown", "bran"], unit: "kg", perPerson });
const basmati = (perPerson = 0.1): Ingredient => ({ item: "Basmati rice", search: ["basmati rice", "basmati"], unit: "kg", perPerson });
const masala: Ingredient = { item: "Curry masala", search: ["masala", "curry powder"], exclude: ["garam", "noodles", "noodle", "flavour", "chips", "crisps"], unit: "each", fixed: 1 };
const garamMasala: Ingredient = { item: "Garam masala", search: ["garam masala"], unit: "each", fixed: 1, optional: true };
const curryLeaves: Ingredient = { item: "Curry leaves", search: ["curry leaves"], unit: "each", fixed: 1, optional: true };
const dhania: Ingredient = { item: "Dhania (coriander)", search: ["dhania", "coriander"], exclude: ["ground", "seeds"], unit: "each", fixed: 1, optional: true };
const mince = (perPerson = 0.15): Ingredient => ({ item: "Beef mince", search: ["beef mince", "lean mince", "mince"], exclude: ["chicken", "pork", "soya", "soy", "pie", "vegetarian", "plant"], unit: "kg", perPerson, meat: true });
const salt: Ingredient = { item: "Salt", search: ["table salt", "fine salt", "salt"], exclude: ["braai", "garlic", "celery", "vinegar", "chips", "crisps", "biltong", "peanuts", "nuts"], unit: "each", fixed: 1, optional: true };
const sugar: Ingredient = { item: "Sugar", search: ["white sugar", "castor sugar", "sugar"], exclude: ["brown", "icing", "free", "beans", "cinnamon", "sweets", "coated"], unit: "each", fixed: 1 };
const cream: Ingredient = { item: "Fresh cream", search: ["fresh cream", "cooking cream", "cream"], exclude: ["ice cream", "cream soda", "cream cheese", "sour", "crackers", "biscuits", "custard", "whipped", "aerosol", "cream style", "creamed"], unit: "litre", fixed: 0.25 };
const custard: Ingredient = { item: "Custard", search: ["custard"], exclude: ["powder", "slice", "creams", "biscuits"], unit: "litre", perPerson: 0.1, optional: true };
const iceCream: Ingredient = { item: "Ice cream", search: ["ice cream"], exclude: ["cone", "cones", "wafer"], unit: "litre", perPerson: 0.15 };

function protein(o: RecipeOptions, perPerson: number): Ingredient {
  if (o.meatCut === "leg" && (o.protein === "mutton" || o.protein === "lamb")) {
    return { item: `${capital(o.protein)} leg for curry`, search: [`${o.protein} leg`, `leg of ${o.protein}`], exclude: [o.protein === "mutton" ? "lamb" : "mutton", "roast", "cooked", "ready", "pie", "mince", "chops"], unit: "kg", perPerson, meat: true };
  }
  switch (o.protein) {
    case "chicken": return { item: "Chicken thighs", search: ["chicken thighs", "chicken thigh", "chicken portions", "chicken pieces", "chicken"], exclude: EXCLUDE_CHICKEN.concat(["breast", "fillet", "fillets", "whole"]), unit: "kg", perPerson, meat: true };
    case "beans": return { item: "Sugar beans", search: ["sugar beans", "dried beans", "beans"], exclude: ["baked", "green", "butter beans", "jelly", "chilli", "chakalaka", "coffee"], unit: "kg", perPerson: 0.1 };
    case "lamb": return { item: "Lamb, cubed on the bone", search: ["lamb curry", "lamb knuckles", "lamb neck", "lamb stewing", "lamb"], exclude: ["chop", "chops", "mince", "leg", "rack", "shank", "ribs"], unit: "kg", perPerson, meat: true };
    case "beef": return { item: "Beef, cubed", search: ["beef goulash", "beef cubes", "stewing beef", "beef shin", "chuck", "beef"], exclude: ["mince", "boerewors", "wors", "steak", "patties", "burger", "biltong", "stock", "sausage", "fillet", "rump", "sirloin", "russian", "polony", "frankfurter"], unit: "kg", perPerson, meat: true };
    case "mutton":
    default: return { item: "Mutton, cubed on the bone", search: ["mutton curry", "mutton"], exclude: ["lamb", "chop", "chops", "mince", "leg", "rack", "shank", "ribs", "knuckles", "cooked", "ready", "pie"], unit: "kg", perPerson, meat: true };
  }
}

const proteinWord = (o: RecipeOptions) => o.protein === "beans" ? "bean" : o.protein;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function curryAccompaniment(o: RecipeOptions, defaultChoice: "rice" | "bunny" = "rice"): Ingredient {
  const choice = o.accompaniment ?? defaultChoice;
  if (choice === "rice") return rice();
  return { item: choice === "bunny" ? "Unsliced white bread" : "Bread for the curry", search: choice === "bunny" ? ["unsliced white bread", "unsliced white", "bread loaf", "white bread"] : ["white bread", "brown bread", "bread loaf", "bread"], ...(choice === "bunny" ? { requiredWords: ["unsliced"] } : {}), exclude: ["roll", "rolls", "crumbs", "flour", "garlic", "banana", ...(choice === "bunny" ? ["brown", "wholewheat", "whole wheat"] : [])], unit: "each", perPerson: choice === "bunny" ? 0.25 : 0.125 };
}

function curryServingSteps(o: RecipeOptions, defaultChoice: "rice" | "bunny" = "rice"): string[] {
  const choice = o.accompaniment ?? defaultChoice;
  const finish = "Finish with garam masala and chopped dhania if using them; taste and adjust the salt.";
  if (choice === "bunny") return [finish, "Cut each unsliced loaf into quarters, hollow out one quarter per person, fill with curry, and put the soft bread back on top. No rice is included."];
  if (choice === "bread") return [finish, "Serve the curry with bread, allowing about two slices per person. I've allowed one loaf per eight people; check the actual loaf has enough slices. No rice is included."];
  return ["Cook the rice while the curry simmers: rinse it, then boil in salted water following its pack instructions and drain.", `${finish} Serve over the rice.`];
}

const BRAAI_MEATS = {
  boerewors: { item: "Boerewors", search: ["boerewors", "wors"], exclude: ["roll", "hot dog", "biltong"] },
  mutton_chops: { item: "Mutton chops", search: ["mutton chops", "mutton chop"], exclude: ["lamb", "cooked", "ready"] },
  lamb_chops: { item: "Lamb chops", search: ["lamb chops", "lamb chop"], exclude: ["mutton", "cooked", "ready"] },
  chicken: { item: "Chicken pieces", search: ["chicken braai pack", "chicken pieces", "chicken drumsticks", "chicken"], exclude: EXCLUDE_CHICKEN.concat(["breast", "fillet", "fillets", "whole"]) },
  steak: { item: "Beef steak", search: ["beef steak", "rump steak", "sirloin steak", "beef rump", "beef sirloin"], exclude: ["pork", "chicken", "pie", "cooked", "ready", "burger", "mince"] },
};
const BRAAI_SIDES: Record<NonNullable<RecipeOptions["braaiSides"]>[number], Ingredient[]> = {
  rolls: [{ item: "Bread rolls", search: ["bread roll", "rolls"], exclude: ["sausage", "spring", "swiss"], unit: "each", perPerson: 1.5 }],
  pap: [{ item: "Maize meal for pap", search: ["maize meal", "mielie meal", "mealie meal", "pap"], unit: "kg", perPerson: 0.1 }],
  chakalaka: [{ item: "Chakalaka", search: ["chakalaka"], unit: "each", perPerson: 0.2 }],
  potato_salad: [{ item: "Potatoes for potato salad", search: ["potatoes", "potato"], exclude: ["chips", "crisps", "sweet", "salad", "wedges", "frozen", "mash"], unit: "kg", perPerson: 0.15 }, { item: "Mayonnaise", search: ["mayonnaise", "mayo"], unit: "each", fixed: 1 }],
  green_salad: [tomatoes(), { item: "Lettuce", search: ["lettuce"], unit: "each", perPerson: 0.2 }],
};
const defaultBraaiMeats: NonNullable<RecipeOptions["braaiMeats"]> = ["boerewors", "lamb_chops", "chicken"];
const defaultBraaiSides: NonNullable<RecipeOptions["braaiSides"]> = ["rolls", "pap", "chakalaka", "potato_salad", "green_salad"];

// ------------------------------------------------------------------ recipes

const BRAAI: Recipe = {
  id: "braai",
  name: () => "A braai",
  match: /\bbraai\b/,
  alwaysPlan: true,
  course: "main",
  prepMinutes: 30,
  cookMinutes: 60,
  ingredients: (o) => [
    ...[...new Set(o.braaiMeats ?? defaultBraaiMeats)].map((meat): Ingredient => ({ ...BRAAI_MEATS[meat], unit: "kg", perPerson: o.braaiMeats ? 0.4 / Math.max(1, new Set(o.braaiMeats).size) : meat === "chicken" ? 0.2 : 0.15, meat: true })),
    ...[...new Set(o.braaiSides ?? defaultBraaiSides)].flatMap(side => BRAAI_SIDES[side]),
    { ...salt, optional: false },
    { item: "Braai spice", search: ["braai salt", "braai spice", "braai seasoning"], unit: "each", fixed: 1 },
    { item: "Charcoal", search: ["charcoal", "briquettes", "braai wood", "firewood"], unit: "each", perPerson: 0.2 },
    { item: "Firelighters", search: ["firelighters", "firelighter"], unit: "each", fixed: 1 },
    { item: "Soft drinks", search: ["soft drink", "cola", "coke", "cream soda", "fanta", "sprite"], unit: "litre", perPerson: 0.7 },
    { item: "Ice", search: ["ice bag", "bag of ice", "ice cubes", "ice"], exclude: ["ice cream", "iced", "lolly", "lollies"], unit: "each", perPerson: 0.2, optional: true },
    { item: "Paper plates", search: ["paper plates", "plates"], unit: "each", fixed: 1, optional: true },
  ],
  steps: (n, o) => [
    `Light the coals about 45 minutes before you want to cook, and wait for a layer of white ash. For ${n}, spread them so one side is hot and one side gentler.`,
    ...((o.braaiSides ?? defaultBraaiSides).includes("pap") ? ["Make the pap while the fire settles: bring salted water to the boil, stir in the maize meal, cover and steam on low for about 30 minutes, stirring now and then."] : []),
    ...((o.braaiSides ?? defaultBraaiSides).includes("potato_salad") ? ["Boil the potatoes for the salad until a knife slides in, cool them, then mix with mayonnaise and a little salt."] : []),
    "Season your selected meat with braai spice. Keep raw meat separate from ready-to-eat food and use clean serving utensils.",
    ...((o.braaiMeats ?? defaultBraaiMeats).includes("chicken") ? ["Chicken goes on first over gentler heat. Allow roughly 30–40 minutes, turn often and verify that it is cooked thoroughly with a food thermometer; clear juices alone are not proof."] : []),
    ...((o.braaiMeats ?? defaultBraaiMeats).includes("boerewors") ? ["Cook boerewors over medium coals, turning often; allow roughly 15–20 minutes, depending on thickness, and cook it thoroughly."] : []),
    ...((o.braaiMeats ?? defaultBraaiMeats).some(meat => meat === "lamb_chops" || meat === "mutton_chops") ? ["Grill the selected chops over the hotter side, turning them, and check doneness; thickness and the fire affect cooking time."] : []),
    ...((o.braaiMeats ?? defaultBraaiMeats).includes("steak") ? ["Grill the steak over the hotter side to your preferred doneness, checking with a thermometer, then rest before serving."] : []),
    ...((o.braaiSides ?? defaultBraaiSides).includes("chakalaka") ? ["Warm the chakalaka last."] : []),
    ...((o.braaiSides ?? defaultBraaiSides).includes("green_salad") ? ["Wash and slice the tomatoes and lettuce for the salad."] : []),
    ...((o.braaiSides ?? defaultBraaiSides).includes("rolls") ? ["Serve with the selected bread rolls."] : []),
  ],
};

const BUNNY: Recipe = {
  id: "bunny",
  name: (o) => `${o.protein === "beans" ? "Bean" : o.protein === "chicken" ? "Chicken" : o.protein === "lamb" ? "Lamb" : "Mutton"} bunny chow`,
  match: /\bbunn(?:y|ies)\b|bunny chow/,
  course: "main",
  defaultProtein: "mutton",
  proteins: ["mutton", "lamb", "chicken", "beans"],
  prepMinutes: 25,
  cookMinutes: 90,
  timing: (o) => ({ prepMinutes: o.meatCut === "leg" ? 35 : 25, cookMinutes: o.protein === "chicken" ? 60 : o.protein === "beans" ? 65 : 110 }),
  ingredients: (o) => [
    o.protein === "chicken"
      ? { item: "Chicken thighs", search: ["chicken thighs", "chicken"], exclude: EXCLUDE_CHICKEN, unit: "kg", perPerson: 0.25, meat: true }
      : o.protein === "beans"
        ? { item: "Sugar beans", search: ["sugar beans", "beans"], exclude: ["baked beans", "green beans", "butter beans", "jelly"], unit: "kg", perPerson: 0.1 }
        : protein({ ...o, protein: o.protein === "lamb" ? "lamb" : "mutton" }, 0.25),
    { item: "Potatoes", search: ["potatoes", "potato"], exclude: ["chips", "crisps", "sweet", "salad", "wedges", "frozen"], unit: "kg", perPerson: 0.15 },
    onions(),
    tomatoes(),
    masala,
    garamMasala,
    gingerGarlic,
    curryLeaves,
    oil,
    { ...salt, optional: false },
    curryAccompaniment(o, "bunny"),
    dhania,
    carrots(0.08, true),
    { item: "Vinegar for sambals", search: ["white vinegar", "brown vinegar", "vinegar"], exclude: ["chips", "crisps"], unit: "each", fixed: 1, optional: true },
    { item: "Fresh chilli for sambals", search: ["fresh chilli", "green chilli", "chillies", "chilli"], exclude: ["sauce", "powder", "chips", "crisps"], unit: "each", fixed: 1, optional: true },
  ],
  steps: (n, o) => [
    ...(o.meatCut === "leg" ? ["Ask the butcher to prepare the selected leg for curry, or trim and cut it into similar-sized pieces before cooking. Bone and edible yield affect portions."] : []),
    `For ${n}: heat the oil and fry the onions, with curry leaves if using them, until golden.`,
    "Add the ginger and garlic for a minute, then the masala with a splash of water so it doesn't burn.",
    o.protein === "beans"
      ? "Add the soaked, parboiled beans and the grated tomatoes, and simmer until thick."
      : `Add the ${o.protein === "chicken" ? "chicken" : o.protein === "lamb" ? "lamb" : "mutton"}, brown it, then add the grated tomatoes. Cover and simmer ${o.protein === "chicken" ? "about 30 minutes" : "about 1½ hours, until tender"}.`,
    "Add the potatoes for the last 25 minutes, with enough water for a thick gravy.",
    "If making the optional carrot sambals, grate the carrots and season with a little vinegar and chilli.",
    ...curryServingSteps(o, "bunny"),
  ],
};

const CURRY: Recipe = {
  id: "curry",
  name: (o) => `${o.protein === "beans" ? "Bean" : capital(o.protein)} curry${o.accompaniment === "bunny" ? " for bunny chow" : ""}`,
  match: /\b(?:chicken|mutton|lamb|beef|bean|beans)?\s*curry\b|\bcurries\b/,
  course: "main",
  defaultProtein: "chicken",
  proteins: ["chicken", "mutton", "lamb", "beef", "beans"],
  prepMinutes: 20,
  cookMinutes: 60,
  timing: (o) => ({ prepMinutes: o.meatCut === "leg" ? 35 : 20, cookMinutes: o.protein === "chicken" ? 55 : o.protein === "beans" ? 65 : 100 }),
  ingredients: (o) => [
    protein(o, o.protein === "chicken" ? 0.22 : 0.25),
    potatoes(0.12),
    onions(),
    tomatoes(),
    gingerGarlic,
    masala,
    garamMasala,
    curryLeaves,
    oil,
    { ...salt, optional: false },
    curryAccompaniment(o),
    dhania,
  ],
  steps: (n, o) => [
    ...(o.meatCut === "leg" ? ["Ask the butcher to prepare the selected leg for curry, or trim and cut it into similar-sized pieces before cooking. Bone and edible yield affect portions."] : []),
    `For ${n}: heat the oil in a heavy pot and fry the onions, with curry leaves if using them, until soft and golden.`,
    "Stir in the ginger and garlic for a minute, then the masala with a splash of water, and cook it out for two minutes.",
    o.protein === "beans"
      ? "Add the soaked, parboiled beans and the grated tomatoes; simmer 30 minutes until the gravy thickens."
      : `Add the ${proteinWord(o)} and brown it all over, then add the grated tomatoes.`,
    o.protein === "beans"
      ? "Add the potatoes and simmer another 20 minutes until tender."
      : `Cover and simmer ${o.protein === "chicken" ? "about 25 minutes" : "about 1¼ hours, until tender"}, adding the potatoes for the last 25 minutes.`,
    ...curryServingSteps(o),
  ],
};

const BREYANI: Recipe = {
  id: "breyani",
  name: (o) => `${o.protein === "beans" ? "Vegetable" : capital(o.protein)} breyani`,
  match: /\b(?:breyani|biryani|biriyani|briyani)\b/,
  course: "main",
  defaultProtein: "chicken",
  proteins: ["chicken", "mutton", "lamb"],
  prepMinutes: 40,
  cookMinutes: 75,
  ingredients: (o) => [
    protein(o, 0.25),
    basmati(0.1),
    { item: "Brown lentils", search: ["brown lentils", "lentils"], exclude: ["soup", "red"], unit: "kg", perPerson: 0.03 },
    potatoes(0.12),
    onions(0.1),
    { item: "Plain yoghurt", search: ["plain yoghurt", "double cream yoghurt", "yoghurt", "amasi", "maas"], exclude: ["drinking", "fruit", "strawberry", "vanilla", "flavoured", "frozen"], unit: "kg", perPerson: 0.05 },
    tomatoes(0.06),
    gingerGarlic,
    masala,
    { item: "Breyani spice", search: ["breyani masala", "biryani masala", "breyani mix", "biryani mix", "breyani"], unit: "each", fixed: 1, optional: true },
    { item: "Whole spices (cinnamon, cardamom, bay leaves)", search: ["cinnamon sticks", "cardamom", "bay leaves", "whole spice"], unit: "each", fixed: 1, optional: true },
    butter,
    oil,
    dhania,
  ],
  steps: (n, o) => [
    `For ${n}: marinate the ${proteinWord(o)} in yoghurt, ginger and garlic, masala, grated tomato and salt — an hour at least, overnight if you can.`,
    "Boil the lentils until just soft; parboil the rice in salted water with the whole spices for 7 minutes, then drain. Both should still have bite.",
    "Fry the sliced onions in oil until deep brown and crisp; fry the halved potatoes in the same oil until golden.",
    "In a heavy pot, layer: the marinated meat, half the onions, the potatoes, the lentils, then the rice. Scatter the remaining onions and dot with butter.",
    `Pour a little water down the side, seal the lid with foil, and cook on medium for 10 minutes, then on the lowest heat ${o.protein === "chicken" ? "for 45 minutes" : "for about 1¼ hours"}.`,
    "Rest 10 minutes before opening, then fold gently and finish with dhania. Serve with a tomato and onion salad.",
  ],
};

const BOBOTIE: Recipe = {
  id: "bobotie",
  name: () => "Bobotie",
  match: /\bbobotie\b/,
  course: "main",
  prepMinutes: 20,
  cookMinutes: 50,
  ingredients: () => [
    mince(0.15),
    onions(0.06),
    { item: "Curry powder", search: ["mild curry powder", "curry powder", "masala"], exclude: ["garam", "noodles"], unit: "each", fixed: 1 },
    { item: "Turmeric", search: ["turmeric", "borrie"], unit: "each", fixed: 1 },
    { item: "Fruit chutney", search: ["chutney"], unit: "each", fixed: 1 },
    { item: "White bread (two slices)", search: ["white bread", "sliced white", "bread"], exclude: ["roll", "rolls", "crumbs", "flour", "garlic", "banana"], unit: "each", fixed: 1 },
    milk(0.05),
    eggs(2),
    { item: "Bay leaves", search: ["bay leaves"], unit: "each", fixed: 1, optional: true },
    { item: "Seedless raisins", search: ["seedless raisins", "raisins", "sultanas"], exclude: ["bran", "chocolate", "biscuit"], unit: "each", fixed: 1, optional: true },
    rice(),
    oil,
  ],
  steps: (n) => [
    `For ${n}: heat the oven to 180 °C. Soak the bread in a cup of the milk.`,
    "Fry the onions in oil until soft, add the curry powder and a teaspoon of turmeric for a minute, then the mince; brown it, breaking it up.",
    "Squeeze the bread and mix it into the mince with the chutney and raisins. Season, and spread into an oven dish.",
    "Whisk the eggs with the rest of the milk, pour over the top, and push in a few bay leaves.",
    "Bake 35–40 minutes until the custard top is set and golden.",
    "Cook the rice with a pinch of turmeric and a few raisins for yellow rice, and serve with chutney.",
  ],
};

const BOLOGNESE: Recipe = {
  id: "bolognese",
  name: () => "Spaghetti bolognese",
  match: /\b(?:spag(?:hetti)?\s*bol(?:ognese)?|bolognese|spaghetti)\b/,
  course: "main",
  prepMinutes: 15,
  cookMinutes: 45,
  ingredients: () => [
    mince(0.13),
    { item: "Spaghetti", search: ["spaghetti"], exclude: ["tinned", "in tomato", "hoops"], unit: "kg", perPerson: 0.1 },
    onions(0.05),
    carrots(0.04),
    garlic,
    tinnedTomatoes(0.1),
    tomatoPaste,
    { item: "Mixed herbs", search: ["mixed herbs", "italian herbs", "oregano", "origanum"], unit: "each", fixed: 1, optional: true },
    oil,
    cheese(0.02),
  ],
  steps: (n) => [
    `For ${n}: fry the chopped onion and grated carrot in a little oil until soft, then the garlic for a minute.`,
    "Add the mince and brown it, breaking it up.",
    "Stir in the tomato paste, then the tinned tomatoes, the herbs and half a tin of water. Season.",
    "Simmer uncovered for 30 minutes, stirring now and then, until thick.",
    "Cook the spaghetti in plenty of salted boiling water for the time on the pack, and drain.",
    "Serve the sauce over the spaghetti with grated cheese.",
  ],
};

const LASAGNE: Recipe = {
  id: "lasagne",
  name: () => "Lasagne",
  match: /\blasagn[ae]\b/,
  course: "main",
  prepMinutes: 30,
  cookMinutes: 75,
  ingredients: () => [
    mince(0.13),
    { item: "Lasagne sheets", search: ["lasagne sheets", "lasagne"], exclude: ["ready meal", "frozen", "meal"], unit: "kg", perPerson: 0.06 },
    onions(0.05),
    garlic,
    tinnedTomatoes(0.1),
    tomatoPaste,
    butter,
    flour,
    milk(0.12),
    cheese(0.05),
    { item: "Mixed herbs", search: ["mixed herbs", "italian herbs", "oregano", "origanum"], unit: "each", fixed: 1, optional: true },
    oil,
  ],
  steps: (n) => [
    `For ${n}: make the meat sauce — fry the onion and garlic, brown the mince, add the tomato paste, tinned tomatoes and herbs, and simmer 25 minutes.`,
    "Make the white sauce: melt 4 tablespoons of butter, stir in 4 tablespoons of flour for a minute, then whisk in the milk a little at a time until smooth and thick. Season, and stir in a handful of cheese.",
    "Heat the oven to 180 °C.",
    "In an oven dish, layer meat sauce, lasagne sheets and white sauce, three times, ending with white sauce.",
    "Cover with the rest of the cheese and bake 40–45 minutes, until golden and a knife slides through the pasta.",
    "Rest 10 minutes before cutting, so it holds its layers.",
  ],
};

const COTTAGE_PIE: Recipe = {
  id: "cottage-pie",
  name: () => "Cottage pie",
  match: /\b(?:cottage|shepherd'?s?)\s*pie\b/,
  course: "main",
  prepMinutes: 25,
  cookMinutes: 50,
  ingredients: () => [
    mince(0.13),
    potatoes(0.25),
    onions(0.05),
    carrots(0.05),
    { item: "Frozen peas", search: ["frozen peas", "garden peas", "peas"], exclude: ["chick", "split", "sugar snap"], unit: "kg", perPerson: 0.04, optional: true },
    stock,
    tomatoPaste,
    butter,
    milk(0.04),
    cheese(0.02),
    oil,
  ],
  steps: (n) => [
    `For ${n}: boil the peeled potatoes until soft, then mash with butter, a little milk and salt.`,
    "Fry the onion and carrot until soft, add the mince and brown it.",
    "Stir in the tomato paste and a stock cube dissolved in a cup of hot water; simmer 15 minutes, adding the peas at the end.",
    "Heat the oven to 200 °C. Spoon the mince into an oven dish and spread the mash over it, roughing up the top with a fork.",
    "Sprinkle with cheese and bake about 25 minutes, until golden.",
  ],
};

const POTJIE: Recipe = {
  id: "potjie",
  name: (o) => `${capital(o.protein === "beans" ? "vegetable" : o.protein)} potjie`,
  match: /\bpotjie(?:kos)?\b/,
  alwaysPlan: true,
  course: "main",
  defaultProtein: "lamb",
  proteins: ["lamb", "beef", "chicken", "mutton"],
  prepMinutes: 30,
  cookMinutes: 180,
  ingredients: (o) => [
    protein(o, 0.3),
    potatoes(0.2),
    carrots(0.08),
    { item: "Butternut", search: ["butternut"], exclude: ["soup"], unit: "kg", perPerson: 0.1 },
    onions(0.08),
    { item: "Mushrooms", search: ["button mushrooms", "mushrooms"], exclude: ["soup", "sauce"], unit: "kg", perPerson: 0.04, optional: true },
    { item: "Green beans", search: ["green beans"], unit: "kg", perPerson: 0.05, optional: true },
    garlic,
    stock,
    oil,
    { item: "Maize meal for pap", search: ["maize meal", "mielie meal", "mealie meal"], unit: "kg", perPerson: 0.1, optional: true },
    { item: "Charcoal", search: ["charcoal", "briquettes", "braai wood", "firewood"], unit: "each", perPerson: 0.15 },
    { item: "Firelighters", search: ["firelighters", "firelighter"], unit: "each", fixed: 1 },
  ],
  steps: (n, o) => [
    `For ${n}: get a gentle fire going under the pot — you want a slow simmer, not a boil, so use only a few coals at a time.`,
    `Heat oil in the pot and brown the ${proteinWord(o)} in batches, then fry the onions and garlic in the same oil.`,
    "Put the meat back, add a stock cube in two cups of hot water, put the lid on, and leave it — about 1½ hours for lamb or beef, 45 minutes for chicken. Don't stir from here on.",
    "Layer the vegetables on top, hardest first: potatoes and carrots, then butternut, then mushrooms and green beans.",
    "Lid on again and simmer another hour, until the potatoes are soft. Add a splash of water only if it sounds dry.",
    "Serve straight from the pot, stirring only now, with pap or rice.",
  ],
};

const ROAST_CHICKEN: Recipe = {
  id: "roast-chicken",
  name: () => "Roast chicken",
  match: /\broast(?:ed)?\s*chicken\b|\bsunday\s*(?:lunch|roast)\b/,
  course: "main",
  prepMinutes: 20,
  cookMinutes: 90,
  ingredients: () => [
    { item: "Whole chicken", search: ["whole chicken", "whole fresh chicken"], exclude: ["roast chicken", "rotisserie", "cooked"], unit: "each", perPerson: 0.25, meat: true },
    potatoes(0.25),
    { item: "Butternut", search: ["butternut"], exclude: ["soup"], unit: "kg", perPerson: 0.12 },
    onions(0.05),
    garlic,
    { item: "Lemon", search: ["lemons", "lemon"], exclude: ["juice", "creams", "twist", "cordial", "pepper"], unit: "each", fixed: 1, optional: true },
    { item: "Rosemary", search: ["rosemary", "mixed herbs"], unit: "each", fixed: 1, optional: true },
    { item: "Gravy", search: ["gravy"], unit: "each", fixed: 1 },
    { item: "Green beans", search: ["green beans"], unit: "kg", perPerson: 0.06, optional: true },
    butter,
    oil,
  ],
  steps: (n) => [
    `For ${n}: heat the oven to 200 °C. Pat the chicken dry, rub with butter, garlic, salt and pepper, and put the halved lemon and rosemary inside.`,
    "Roast about 20 minutes per 500 g plus 20 minutes — around 1½ hours for a 1,8 kg bird — until the juices from the thigh run clear.",
    "Halve the potatoes, parboil them 8 minutes, toss in oil and salt, and roast beside the chicken for the last hour.",
    "Roast the butternut and onion wedges in oil for the last 40 minutes.",
    "Rest the chicken 10 minutes under foil while you make the gravy and steam the green beans.",
  ],
};

const BEEF_STEW: Recipe = {
  id: "stew",
  name: (o) => `${capital(o.protein)} stew`,
  match: /\b(?:beef|lamb|mutton|chicken)?\s*stew\b/,
  course: "main",
  defaultProtein: "beef",
  proteins: ["beef", "lamb", "mutton", "chicken"],
  prepMinutes: 20,
  cookMinutes: 120,
  ingredients: (o) => [
    protein(o, 0.25),
    potatoes(0.18),
    carrots(0.08),
    onions(0.06),
    tomatoes(0.06),
    stock,
    flour,
    oil,
    rice(0.08),
  ],
  steps: (n, o) => [
    `For ${n}: toss the ${proteinWord(o)} in a little seasoned flour and brown it in oil in batches; set aside.`,
    "Fry the onions in the same pot until soft, then add the grated tomatoes.",
    "Return the meat, add a stock cube in three cups of hot water, cover and simmer gently — about 1½ hours for beef, lamb or mutton, 40 minutes for chicken.",
    "Add the potatoes and carrots for the last 35 minutes, until soft and the gravy has thickened.",
    "Serve with rice or pap.",
  ],
};

const STIR_FRY: Recipe = {
  id: "stir-fry",
  name: () => "Chicken stir-fry",
  match: /\bstir[\s-]?fry\b/,
  course: "main",
  defaultProtein: "chicken",
  prepMinutes: 15,
  cookMinutes: 15,
  ingredients: () => [
    { item: "Chicken breast fillets", search: ["chicken breast fillets", "chicken fillets", "chicken breasts", "chicken breast"], exclude: ["crumbed", "burger", "strips"], unit: "kg", perPerson: 0.15, meat: true },
    { item: "Egg noodles", search: ["egg noodles", "noodles"], exclude: ["instant", "2-minute", "2 minute", "maggi", "flavour", "cup"], unit: "kg", perPerson: 0.08 },
    { item: "Stir-fry vegetables", search: ["stir fry vegetables", "stir-fry vegetables", "stir fry", "peppers", "pepper"], exclude: ["sauce", "black pepper", "steak", "spice"], unit: "kg", perPerson: 0.1 },
    { item: "Soy sauce", search: ["soy sauce"], unit: "each", fixed: 1 },
    gingerGarlic,
    { item: "Spring onions", search: ["spring onions", "spring onion"], unit: "each", fixed: 1, optional: true },
    oil,
  ],
  steps: (n) => [
    `For ${n}: slice the chicken into thin strips; cook the noodles for the time on the pack, drain and toss with a little oil.`,
    "Get a wok or large pan very hot with a little oil, and fry the chicken in batches until browned and cooked through; set aside.",
    "Fry the ginger and garlic for 30 seconds, then the vegetables for 3–4 minutes so they keep their crunch.",
    "Return the chicken, add the noodles and 3–4 tablespoons of soy sauce, and toss until hot.",
    "Finish with sliced spring onions and serve at once.",
  ],
};

const BUTTER_CHICKEN: Recipe = {
  id: "butter-chicken",
  name: () => "Butter chicken",
  match: /\bbutter\s*chicken\b|\bmurgh\s*makhani\b/,
  course: "main",
  defaultProtein: "chicken",
  prepMinutes: 20,
  cookMinutes: 40,
  ingredients: () => [
    { item: "Chicken thighs", search: ["chicken thigh fillets", "chicken thighs", "chicken fillets", "chicken breast fillets"], exclude: EXCLUDE_CHICKEN, unit: "kg", perPerson: 0.2, meat: true },
    butter,
    cream,
    tinnedTomatoes(0.08),
    onions(0.04),
    gingerGarlic,
    garamMasala,
    { item: "Plain yoghurt", search: ["plain yoghurt", "double cream yoghurt", "yoghurt"], exclude: ["drinking", "fruit", "strawberry", "vanilla", "flavoured", "frozen"], unit: "kg", perPerson: 0.03 },
    masala,
    basmati(0.08),
    { item: "Naan", search: ["naan", "roti", "wraps"], unit: "each", perPerson: 1, optional: true },
  ],
  steps: (n) => [
    `For ${n}: cut the chicken into bite-sized pieces and marinate in yoghurt, half the ginger and garlic, a teaspoon of masala and salt — 30 minutes or longer.`,
    "Fry the chicken in a little butter until browned; set aside.",
    "In the same pan melt more butter, soften the onion, add the rest of the ginger and garlic and the garam masala, then the tinned tomatoes. Simmer 10 minutes and blend smooth if you like.",
    "Stir in the cream, return the chicken, and simmer 10 minutes until cooked through and the sauce is rich.",
    "Serve with basmati rice and naan.",
  ],
};

const MAC_CHEESE: Recipe = {
  id: "mac-cheese",
  name: () => "Macaroni and cheese",
  match: /\bmac(?:aroni)?\s*(?:and|&|n'?)\s*cheese\b/,
  course: "main",
  prepMinutes: 10,
  cookMinutes: 35,
  ingredients: () => [
    { item: "Macaroni", search: ["macaroni", "elbow"], exclude: ["cheese", "ready", "meal"], unit: "kg", perPerson: 0.09 },
    cheese(0.06),
    butter,
    flour,
    milk(0.15),
    { item: "Mustard", search: ["mustard"], exclude: ["seeds", "seed"], unit: "each", fixed: 1, optional: true },
  ],
  steps: (n) => [
    `For ${n}: heat the oven to 190 °C and boil the macaroni for two minutes less than the pack says; drain.`,
    "Melt 3 tablespoons of butter, stir in 3 tablespoons of flour for a minute, then whisk in the milk until smooth and thick.",
    "Off the heat, stir in two thirds of the cheese and a teaspoon of mustard; season.",
    "Fold in the macaroni, tip into an oven dish, top with the rest of the cheese, and bake 20 minutes until bubbling and golden.",
  ],
};

const FISH_CHIPS: Recipe = {
  id: "fish-chips",
  name: () => "Fish and chips",
  match: /\bfish\s*(?:and|&|n'?)\s*chips\b/,
  course: "main",
  prepMinutes: 15,
  cookMinutes: 30,
  ingredients: () => [
    { item: "Hake fillets", search: ["hake fillets", "hake", "fish fillets"], exclude: ["crumbed", "battered", "fingers", "cakes"], unit: "kg", perPerson: 0.18 },
    { item: "Potatoes for chips", search: ["potatoes", "potato", "frozen chips", "oven chips"], exclude: ["crisps", "sweet", "salad", "wedges", "mash"], unit: "kg", perPerson: 0.25 },
    flour,
    eggs(1, false),
    { item: "Lemon", search: ["lemons", "lemon"], exclude: ["juice", "creams", "twist", "cordial", "pepper"], unit: "each", fixed: 1 },
    { item: "Tartare sauce", search: ["tartare sauce", "tartar sauce"], unit: "each", fixed: 1, optional: true },
    oil,
  ],
  steps: (n) => [
    `For ${n}: cut the potatoes into chips, rinse and dry well. Fry in oil at about 160 °C for 6 minutes, lift out, then again at 190 °C until golden and crisp.`,
    "Pat the hake dry and season. Dip each piece in flour, then beaten egg, then flour again.",
    "Fry the fish in hot oil about 3 minutes a side until golden and it flakes easily.",
    "Drain on paper towel and serve with lemon wedges and tartare sauce.",
  ],
};

const BREAKFAST: Recipe = {
  id: "breakfast",
  name: () => "A full breakfast",
  match: /\b(?:full|big|english|family|cooked|sunday)\s*breakfast\b|\bbrunch\b/,
  course: "breakfast",
  prepMinutes: 10,
  cookMinutes: 25,
  ingredients: () => [
    eggs(2, false),
    { item: "Bacon", search: ["back bacon", "streaky bacon", "bacon"], exclude: ["bits", "flavour", "chips", "crisps", "kips"], unit: "kg", perPerson: 0.08, meat: true },
    { item: "Boerewors", search: ["boerewors", "wors", "pork sausages", "sausages"], exclude: ["roll"], unit: "kg", perPerson: 0.08, meat: true },
    tomatoes(0.08),
    { item: "Mushrooms", search: ["button mushrooms", "mushrooms"], exclude: ["soup", "sauce"], unit: "kg", perPerson: 0.05, optional: true },
    { item: "Baked beans", search: ["baked beans"], unit: "each", perPerson: 0.25, optional: true },
    { item: "Bread", search: ["white bread", "brown bread", "bread"], exclude: ["roll", "rolls", "crumbs", "flour", "garlic", "banana"], unit: "each", perPerson: 0.25 },
    butter,
    { item: "Orange juice", search: ["orange juice", "fruit juice", "juice"], exclude: ["concentrate", "cordial"], unit: "litre", perPerson: 0.25, optional: true },
  ],
  steps: (n) => [
    `For ${n}: start the boerewors first in a pan on medium heat — it takes about 15 minutes, turned often.`,
    "Fry the bacon until crisp; keep everything warm in a low oven as it's done.",
    "In the bacon fat, fry the halved tomatoes and the mushrooms for 4–5 minutes.",
    "Warm the baked beans and make the toast.",
    "Fry or scramble the eggs last, so they go to the table hot.",
  ],
};

const SOUP: Recipe = {
  id: "soup",
  name: () => "Vegetable soup",
  match: /\b(?:vegetable|veg|winter|beef|chicken)\s*soup\b/,
  course: "main",
  prepMinutes: 20,
  cookMinutes: 60,
  ingredients: () => [
    { item: "Soup mix", search: ["soup mix", "soup and stew mix"], exclude: ["packet soup", "cup"], unit: "each", fixed: 1 },
    carrots(0.08),
    potatoes(0.12),
    onions(0.05),
    { item: "Celery", search: ["celery"], exclude: ["salt", "seeds"], unit: "each", fixed: 1, optional: true },
    tinnedTomatoes(0.08),
    stock,
    oil,
    { item: "Bread", search: ["brown bread", "white bread", "bread"], exclude: ["roll", "rolls", "crumbs", "flour", "garlic", "banana"], unit: "each", perPerson: 0.2, optional: true },
  ],
  steps: (n) => [
    `For ${n}: rinse the soup mix and soak it while you chop the vegetables.`,
    "Soften the onion and celery in a little oil in a big pot.",
    "Add the carrots, potatoes, soup mix, tinned tomatoes and stock cubes, with water to cover by a few centimetres.",
    "Simmer, partly covered, for about an hour, until the soup mix is soft and thick. Top up with water if it gets too thick.",
    "Season and serve with fresh bread.",
  ],
};

const PANCAKES: Recipe = {
  id: "pancakes",
  name: () => "Pancakes",
  match: /\bpancakes?\b|\bcrepes?\b/,
  course: "dessert",
  prepMinutes: 10,
  cookMinutes: 30,
  ingredients: () => [
    flour,
    eggs(1, false),
    milk(0.12),
    oil,
    { item: "Cinnamon sugar", search: ["cinnamon sugar", "ground cinnamon", "cinnamon"], exclude: ["sticks", "rolls", "biscuits"], unit: "each", fixed: 1 },
    { item: "Lemon", search: ["lemons", "lemon"], exclude: ["juice", "creams", "twist", "cordial", "pepper"], unit: "each", fixed: 1, optional: true },
  ],
  steps: (n) => [
    `For ${n}: whisk a cup of flour per two people with a pinch of salt, the eggs and the milk until smooth and as thin as cream. Rest 15 minutes.`,
    "Heat a non-stick pan with a few drops of oil until hot.",
    "Pour in just enough batter to coat the pan, swirl, and cook about a minute until the edges lift; flip and cook 30 seconds.",
    "Sprinkle with cinnamon sugar and a squeeze of lemon, and roll up.",
  ],
};

const MALVA: Recipe = {
  id: "malva",
  name: () => "Malva pudding",
  match: /\bmalva\b/,
  course: "dessert",
  prepMinutes: 15,
  cookMinutes: 45,
  ingredients: () => [
    sugar,
    eggs(1),
    { item: "Apricot jam", search: ["apricot jam", "jam"], exclude: ["doughnut", "biscuits", "tart"], unit: "each", fixed: 1 },
    flour,
    { item: "Bicarbonate of soda", search: ["bicarbonate of soda", "bicarbonate", "bicarb", "baking soda"], unit: "each", fixed: 1 },
    butter,
    { item: "Vinegar", search: ["white vinegar", "brown vinegar", "vinegar"], exclude: ["chips", "crisps", "salt"], unit: "each", fixed: 1 },
    milk(0.04),
    cream,
    custard,
  ],
  steps: (n) => [
    `For ${n}: heat the oven to 180 °C and butter an oven dish.`,
    "Beat a cup of sugar with the egg until pale, then beat in a tablespoon of apricot jam.",
    "Sift in a cup of flour and a teaspoon of bicarb. Melt a tablespoon of butter with a teaspoon of vinegar and stir it in with half a cup of milk.",
    "Bake about 45 minutes, until brown and a skewer comes out clean.",
    "While it bakes, heat the cream, a few tablespoons of butter, half a cup of sugar and a little hot water until melted.",
    "Pour the sauce over the hot pudding straight from the oven and let it soak in. Serve warm with custard or ice cream.",
  ],
};

const MILK_TART: Recipe = {
  id: "milk-tart",
  name: () => "Milk tart",
  match: /\bmilk\s*tart\b|\bmelktert\b/,
  course: "dessert",
  prepMinutes: 25,
  cookMinutes: 30,
  ingredients: () => [
    milk(0.1),
    sugar,
    eggs(2),
    { item: "Cornflour (Maizena)", search: ["maizena", "cornflour", "corn flour"], unit: "each", fixed: 1 },
    flour,
    butter,
    { item: "Vanilla essence", search: ["vanilla essence", "vanilla extract", "vanilla"], exclude: ["ice cream", "yoghurt", "custard", "wafers"], unit: "each", fixed: 1 },
    { item: "Ground cinnamon", search: ["ground cinnamon", "cinnamon"], exclude: ["sticks", "rolls", "biscuits"], unit: "each", fixed: 1 },
    { item: "Tennis biscuits (for the crust)", search: ["tennis biscuits", "marie biscuits", "biscuits"], exclude: ["dog"], unit: "each", fixed: 1, optional: true },
  ],
  steps: (n) => [
    `For ${n}: make a crust — crush a packet of Tennis biscuits with 100 g melted butter and press into a pie dish; chill it.`,
    "Bring 1 litre of milk to a simmer with a tablespoon of butter.",
    "Whisk the eggs with ¾ cup of sugar, 3 tablespoons of flour and 3 tablespoons of Maizena until smooth.",
    "Pour a little hot milk into the egg mix, whisking, then pour it all back into the pot and stir on low heat until thick and smooth, about 5 minutes. Add a teaspoon of vanilla.",
    "Pour into the crust, dust with cinnamon, and let it set in the fridge for at least 2 hours.",
  ],
};

/**
 * Every dish Noah can plan, most specific first: "butter chicken" is not a
 * curry, "cottage pie" is not a pie, and the first match by position in the
 * message wins when they overlap.
 */
export const RECIPES: Recipe[] = [
  BRAAI, BUNNY, BREYANI, BUTTER_CHICKEN, CURRY, BOBOTIE, LASAGNE, BOLOGNESE, COTTAGE_PIE, POTJIE,
  ROAST_CHICKEN, BEEF_STEW, STIR_FRY, MAC_CHEESE, FISH_CHIPS, BREAKFAST, SOUP, PANCAKES, MALVA, MILK_TART,
];

/** A generic dessert, for "and dessert" when no dessert dish is named. */
export const DESSERT_LINES: Ingredient[] = [
  { item: "Malva pudding", search: ["malva"], unit: "each", perPerson: 1 / 6 },
  iceCream,
  custard,
];

/** A selected ready-made dessert is not permission to add two alternatives. */
export function readIceCreamFlavour(text: string): RecipeOptions["iceCreamFlavour"] {
  const normal = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\bhaagen[ -]?dazs\b/g, " ");
  const generic = new Set(["some", "any", "an", "the", "and", "with", "plus", "add", "include", "get", "want", "me", "please", "dessert"]);
  const found: string[] = [];
  for (const match of normal.matchAll(/\bice[ -]?cream\b/g)) {
    const before = normal.slice(0, match.index).match(/([a-z]+)(?:\s+(?:or|and)\s+([a-z]+))?\s*$/);
    const suffix = normal.slice(match.index! + match[0].length);
    const after = suffix.match(/^\s+in\s+([a-z]+)/) ?? suffix.match(/^\s+(vanilla|chocolate|strawberry|pistachio)\b/);
    const words = after ? [after[1]] : before ? [before[1], before[2]].filter(Boolean) : [];
    found.push(...words.filter(word => !generic.has(word)));
  }
  // An unavailable or ambiguous named flavour stays a constraint: never downgrade it to generic ice cream.
  const unique = [...new Set(found)];
  return unique.length ? unique.join(" or ") : undefined;
}
export function dessertIngredients(choice: RecipeOptions["dessertChoice"], flavour?: RecipeOptions["iceCreamFlavour"]): Ingredient[] {
  if (choice === "none") return [];
  if (choice === "ice_cream") return [flavour ? { ...iceCream, item: `${flavour.charAt(0).toUpperCase() + flavour.slice(1)} ice cream`, requiredWords: [flavour] } : iceCream];
  if (choice === "malva") return [{ item: "Ready-made malva pudding", search: ["malva pudding", "malva"], exclude: ["mix", "flour", "custard", "ice cream"], unit: "kg", perPerson: 0.12 }];
  return DESSERT_LINES;
}

/** The dish names, for "I can plan …" when a request names one Noah doesn't know. */
export function recipeNames(): string[] {
  const base: RecipeOptions = { halaal: false, dessert: false, protein: "chicken" };
  return RECIPES.map((r) => r.name({ ...base, protein: r.defaultProtein ?? "chicken" }).toLowerCase());
}

/** Total time in words: "about 1 hour 20 minutes". */
export function timeInWords(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} minutes`;
  return `${h} ${h === 1 ? "hour" : "hours"}${m ? ` ${m} minutes` : ""}`;
}

/**
 * Everyday things on a shopping list, matched the way a person means them:
 * "milk" is fresh milk, not coconut milk or a milk tart; "bread" is a loaf,
 * not rolls; "chicken" is raw chicken, not a rotisserie. Anything not here is
 * matched on every word the customer wrote.
 */
export const STAPLES: Record<string, Ingredient> = {
  milk: milk(),
  egg: eggs(6),
  bread: { item: "Bread", search: ["white bread", "brown bread", "bread"], exclude: ["roll", "rolls", "crumbs", "flour", "garlic", "banana", "naan"], unit: "each", fixed: 1 },
  butter,
  cheese: cheese(),
  sugar,
  rice: rice(),
  flour,
  oil,
  potato: potatoes(),
  onion: onions(),
  tomato: tomatoes(),
  carrot: carrots(),
  mince: mince(),
  chicken: { item: "Chicken", search: ["chicken braai pack", "chicken pieces", "chicken drumsticks", "chicken thighs", "chicken"], exclude: EXCLUDE_CHICKEN, unit: "kg", fixed: 1, meat: true },
  "maize meal": { item: "Maize meal", search: ["maize meal", "mielie meal", "mealie meal"], unit: "kg", fixed: 2.5 },
  "mielie meal": { item: "Maize meal", search: ["maize meal", "mielie meal", "mealie meal"], unit: "kg", fixed: 2.5 },
  "mealie meal": { item: "Maize meal", search: ["maize meal", "mielie meal", "mealie meal"], unit: "kg", fixed: 2.5 },
  tea: { item: "Tea", search: ["rooibos tea", "black tea", "tea"], exclude: ["iced", "ice"], unit: "each", fixed: 1 },
  coffee: { item: "Coffee", search: ["instant coffee", "filter coffee", "coffee"], exclude: ["creamer", "mug"], unit: "each", fixed: 1 },
  salt,
};

/** Bought by weight, so "6 apples" is not six bags of apples. */
export const PRODUCE = new Set([
  "apple", "banana", "orange", "naartjie", "lemon", "lime", "mango", "avocado", "pear", "peach", "plum", "grape",
  "potato", "onion", "tomato", "carrot", "pepper", "cucumber", "chilli", "chili", "beetroot", "garlic", "ginger",
]);
