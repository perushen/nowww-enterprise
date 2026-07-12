/** Shared brand tokens for web + mobile (nowww.co.za + Careem-style super-app IA) */
export const brand = {
  name: "nowww",
  tagline: "Anything. Anytime. Anywhere.",
  headline: "The everything app",
  colors: {
    primary: "#00ff9f",
    primaryDim: "#00cc7f",
    bg: "#0a0a0a",
    surface: "#121212",
    surfaceElevated: "#1a1a1a",
    border: "rgba(255,255,255,0.1)",
    text: "#ffffff",
    textMuted: "#9ca3af",
    danger: "#f87171",
    warning: "#fbbf24",
  },
  radius: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    full: 9999,
  },
} as const;

export const navTabs = [
  { href: "/", label: "Home", id: "home" },
  { href: "/feed", label: "Feed", id: "feed" },
  { href: "/ride", label: "Ride", id: "ride" },
  { href: "/offers", label: "Offers", id: "offers" },
  { href: "/orders", label: "Orders", id: "orders" },
] as const;

export const aiIntents = [
  {
    id: "emergency",
    prompt: "I have an emergency, send help",
    subtitle: "Immediate assistance and emergency response",
  },
  {
    id: "dinner",
    prompt: "Plan dinner for 8 guests with wine pairings",
    subtitle: "Multi-course meal planning and coordination",
  },
  {
    id: "braai",
    prompt: "Order everything for a braai this weekend",
    subtitle: "Event prep and bulk ordering",
  },
  {
    id: "airport",
    prompt: "I need a ride to the airport",
    subtitle: "On-demand transport booking",
  },
  {
    id: "movie",
    prompt: "Get me everything I need for a movie night",
    subtitle: "Smart recommendations based on context",
  },
  {
    id: "liquor",
    prompt: "Craft gin and ice for a house party",
    subtitle: "Licensed liquor delivery, 18+ ID check",
  },
  {
    id: "cannabis",
    prompt: "Legal cannabis essentials for the evening",
    subtitle: "Licensed cannabis delivery, 18+ ID check",
  },
  {
    id: "essentials",
    prompt: "Stock up on weekly essentials",
    subtitle: "Routine grocery replenishment",
  },
  {
    id: "fashion",
    prompt: "Outfit for a weekend event in Durban",
    subtitle: "Fashion delivery from local and brand stores",
  },
  {
    id: "beauty",
    prompt: "Skincare and makeup restock for the week",
    subtitle: "Beauty and personal care delivered",
  },
  {
    id: "pharma",
    prompt: "Chronic meds refill and vitamins",
    subtitle: "Pharmaceuticals and wellness scripts",
  },
  {
    id: "multi",
    prompt: "Book a cab and order groceries for when I arrive",
    subtitle: "Orchestrate multiple services simultaneously",
  },
] as const;

export const serviceCatalog = [
  {
    key: "RIDE" as const,
    label: "Ride",
    href: "/ride",
    description: "Go anywhere in minutes",
    base: 65,
  },
  {
    key: "GROCERY" as const,
    label: "Feed",
    href: "/feed",
    description: "Groceries and meals delivered",
    base: 35,
  },
  {
    key: "LIQUOR" as const,
    label: "Liquor",
    href: "/order?type=LIQUOR",
    description: "Wine, spirits and ice (18+)",
    base: 120,
  },
  {
    key: "CANNABIS" as const,
    label: "Cannabis",
    href: "/order?type=CANNABIS",
    description: "Licensed cannabis delivery (18+)",
    base: 180,
  },
  {
    key: "FASHION" as const,
    label: "Fashion",
    href: "/order?type=FASHION",
    description: "Apparel, sneakers and accessories",
    base: 95,
  },
  {
    key: "BEAUTY" as const,
    label: "Beauty",
    href: "/order?type=BEAUTY",
    description: "Skincare, makeup and fragrance",
    base: 85,
  },
  {
    key: "PHARMACY" as const,
    label: "Pharma",
    href: "/order?type=PHARMACY",
    description: "Scripts, OTC and wellness",
    base: 40,
  },
  {
    key: "DELIVERY" as const,
    label: "Delivery",
    href: "/order?type=DELIVERY",
    description: "Parcels across the city",
    base: 45,
  },
  {
    key: "HOTEL" as const,
    label: "Stay",
    href: "/order?type=HOTEL",
    description: "Hotels and short stays",
    base: 890,
  },
  {
    key: "FLIGHT" as const,
    label: "Fly",
    href: "/order?type=FLIGHT",
    description: "Domestic SA flights",
    base: 1200,
  },
];

/** Careem-style pillars: verb + adverb + horizontal / grid service tiles */
export const servicePillars = [
  {
    id: "go",
    verb: "Go",
    adverb: "anywhere",
    href: "/ride",
    services: [
      { label: "Rides", href: "/ride", icon: "car" as const },
      { label: "Airport", href: "/ride?dest=airport", icon: "plane" as const },
      { label: "Taxi", href: "/ride", icon: "car" as const },
      { label: "School", href: "/ride", icon: "users" as const },
    ],
  },
  {
    id: "eat",
    verb: "Eat",
    adverb: "anytime",
    href: "/feed",
    services: [
      { label: "Food", href: "/feed", icon: "utensils" as const },
      {
        label: "Groceries",
        href: "/order?type=GROCERY",
        icon: "package" as const,
      },
      { label: "Braai", href: "/order?prompt=braai", icon: "flame" as const },
      { label: "Coffee", href: "/feed", icon: "coffee" as const },
    ],
  },
  {
    id: "sip",
    verb: "Sip",
    adverb: "responsibly",
    href: "/order?type=LIQUOR",
    services: [
      {
        label: "Wine",
        href: "/order?type=LIQUOR&prompt=wine",
        icon: "wine" as const,
      },
      {
        label: "Spirits",
        href: "/order?type=LIQUOR&prompt=spirits",
        icon: "glass" as const,
      },
      {
        label: "Beer",
        href: "/order?type=LIQUOR&prompt=beer",
        icon: "beer" as const,
      },
      {
        label: "Ice & mixers",
        href: "/order?type=LIQUOR&prompt=ice%20and%20mixers",
        icon: "droplet" as const,
      },
    ],
  },
  {
    id: "chill",
    verb: "Chill",
    adverb: "legally",
    href: "/order?type=CANNABIS",
    services: [
      {
        label: "Flower",
        href: "/order?type=CANNABIS&prompt=flower",
        icon: "leaf" as const,
      },
      {
        label: "Edibles",
        href: "/order?type=CANNABIS&prompt=edibles",
        icon: "cookie" as const,
      },
      {
        label: "Vapes",
        href: "/order?type=CANNABIS&prompt=vapes",
        icon: "wind" as const,
      },
      {
        label: "Accessories",
        href: "/order?type=CANNABIS&prompt=accessories",
        icon: "package" as const,
      },
    ],
  },
  {
    id: "look",
    verb: "Look",
    adverb: "ready",
    href: "/order?type=FASHION",
    services: [
      {
        label: "Fashion",
        href: "/order?type=FASHION",
        icon: "shirt" as const,
      },
      {
        label: "Sneakers",
        href: "/order?type=FASHION&prompt=sneakers",
        icon: "footprints" as const,
      },
      {
        label: "Beauty",
        href: "/order?type=BEAUTY",
        icon: "heart" as const,
      },
      {
        label: "Fragrance",
        href: "/order?type=BEAUTY&prompt=fragrance",
        icon: "flower" as const,
      },
    ],
  },
  {
    id: "care",
    verb: "Care",
    adverb: "well",
    href: "/order?type=PHARMACY",
    services: [
      {
        label: "Pharma",
        href: "/order?type=PHARMACY",
        icon: "pill" as const,
      },
      {
        label: "Scripts",
        href: "/order?type=PHARMACY&prompt=prescription",
        icon: "clipboard" as const,
      },
      {
        label: "Vitamins",
        href: "/order?type=PHARMACY&prompt=vitamins",
        icon: "heart" as const,
      },
      {
        label: "Wellness",
        href: "/order?type=PHARMACY&prompt=wellness",
        icon: "activity" as const,
      },
    ],
  },
  {
    id: "get",
    verb: "Get",
    adverb: "anything",
    href: "/order",
    services: [
      {
        label: "Delivery",
        href: "/order?type=DELIVERY",
        icon: "package" as const,
      },
      {
        label: "Fashion",
        href: "/order?type=FASHION",
        icon: "shirt" as const,
      },
      { label: "Stay", href: "/order?type=HOTEL", icon: "hotel" as const },
      { label: "Fly", href: "/order?type=FLIGHT", icon: "plane" as const },
    ],
  },
  {
    id: "pay",
    verb: "Pay",
    adverb: "anyone",
    href: "/order",
    services: [
      { label: "Checkout", href: "/order", icon: "wallet" as const },
      { label: "Offers", href: "/offers", icon: "tag" as const },
      { label: "Orders", href: "/orders", icon: "list" as const },
      { label: "Ozow", href: "/order", icon: "zap" as const },
    ],
  },
] as const;

export const promoCards = [
  {
    id: "rides",
    badge: "Rides",
    title: "Airport runs from R65",
    body: "Book to King Shaka and arrive stress-free.",
    href: "/ride",
    tone: "from-emerald-500/25 to-transparent",
  },
  {
    id: "food",
    badge: "Feed",
    title: "Free delivery on first order",
    body: "Groceries and meals planned by AI.",
    href: "/feed",
    tone: "from-lime-400/20 to-transparent",
  },
  {
    id: "liquor",
    badge: "Liquor · 18+",
    title: "Same-day spirits & wine",
    body: "Licensed stores. ID checked on delivery.",
    href: "/order?type=LIQUOR",
    tone: "from-amber-400/20 to-transparent",
  },
  {
    id: "cannabis",
    badge: "Cannabis · 18+",
    title: "Legal cannabis delivered",
    body: "Licensed partners. Private, discreet, verified.",
    href: "/order?type=CANNABIS",
    tone: "from-green-500/25 to-transparent",
  },
  {
    id: "fashion",
    badge: "Fashion",
    title: "Same-day streetwear & fits",
    body: "Apparel, sneakers and accessories near you.",
    href: "/order?type=FASHION",
    tone: "from-fuchsia-400/20 to-transparent",
  },
  {
    id: "beauty",
    badge: "Beauty",
    title: "Skincare & makeup restock",
    body: "Beauty favourites delivered to your door.",
    href: "/order?type=BEAUTY",
    tone: "from-rose-400/20 to-transparent",
  },
  {
    id: "pharma",
    badge: "Pharma",
    title: "Scripts & OTC in under an hour",
    body: "Licensed pharmacies. Chronic refills too.",
    href: "/order?type=PHARMACY",
    tone: "from-sky-400/20 to-transparent",
  },
  {
    id: "plus",
    badge: "nowww+",
    title: "Save on everyday orders",
    body: "Priority support and member deals.",
    href: "/offers",
    tone: "from-teal-400/20 to-transparent",
  },
  {
    id: "multi",
    badge: "AI",
    title: "Ride + braai + drinks in one ask",
    body: "One prompt. Multiple services.",
    href: "/order",
    tone: "from-primary/25 to-transparent",
  },
] as const;
