/** Shared brand tokens for web + mobile (nowww.co.za inspired) */
export const brand = {
  name: "nowww",
  tagline: "Anything. Anytime. Anywhere.",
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
    id: "essentials",
    prompt: "Stock up on weekly essentials",
    subtitle: "Routine grocery replenishment",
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
    key: "DELIVERY" as const,
    label: "Delivery",
    href: "/order?type=DELIVERY",
    description: "Parcels across the city",
    base: 45,
  },
  {
    key: "PHARMACY" as const,
    label: "Pharmacy",
    href: "/order?type=PHARMACY",
    description: "Scripts and essentials",
    base: 40,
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
