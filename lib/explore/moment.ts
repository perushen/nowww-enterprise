import { dayPartFor, localParts, type DayPart } from "@/lib/context";

/**
 * The five places worth starting from right now.
 *
 * The category architecture is comprehensive; the first screen is not. At 07:30
 * someone wants coffee and a way to work far more often than a furniture store,
 * so Explore leads with what the hour suggests and keeps "All categories" one
 * press away. Nothing here is hidden - only ordered.
 */

export type Shortcut = {
  label: string;
  categoryId: string;
  subcategoryId?: string;
  icon: string;
};

const MORNING: Shortcut[] = [
  { label: "Coffee", categoryId: "food-drink", subcategoryId: "cafes", icon: "Coffee" },
  { label: "Breakfast", categoryId: "food-drink", subcategoryId: "breakfast", icon: "Croissant" },
  { label: "Transport", categoryId: "mobility", icon: "Car" },
  { label: "Groceries", categoryId: "grocery", icon: "ShoppingBasket" },
  { label: "Pharmacy", categoryId: "pharmacy", icon: "Pill" },
];

const LUNCH: Shortcut[] = [
  { label: "Lunch", categoryId: "food-drink", icon: "UtensilsCrossed" },
  { label: "Fast Food", categoryId: "food-drink", subcategoryId: "fast-food", icon: "Sandwich" },
  { label: "Groceries", categoryId: "grocery", icon: "ShoppingBasket" },
  { label: "Shopping", categoryId: "fashion", icon: "Shirt" },
  { label: "Services", categoryId: "services", icon: "Wrench" },
];

const AFTERNOON: Shortcut[] = [
  { label: "Groceries", categoryId: "grocery", icon: "ShoppingBasket" },
  { label: "Snacks", categoryId: "grocery", subcategoryId: "snacks", icon: "Popcorn" },
  { label: "Services", categoryId: "services", icon: "Wrench" },
  { label: "Pharmacy", categoryId: "pharmacy", icon: "Pill" },
  { label: "Send a parcel", categoryId: "mobility", subcategoryId: "courier", icon: "Package" },
];

const EVENING: Shortcut[] = [
  { label: "Dinner", categoryId: "food-drink", icon: "UtensilsCrossed" },
  { label: "Fast Food", categoryId: "food-drink", subcategoryId: "fast-food", icon: "Sandwich" },
  { label: "Groceries", categoryId: "grocery", icon: "ShoppingBasket" },
  { label: "Transport", categoryId: "mobility", icon: "Car" },
  { label: "Pharmacy", categoryId: "pharmacy", icon: "Pill" },
];

/** Friday and Saturday evenings lean towards going out. */
const WEEKEND_EVENING: Shortcut[] = [
  { label: "Restaurants", categoryId: "food-drink", subcategoryId: "restaurants", icon: "UtensilsCrossed" },
  { label: "Fast Food", categoryId: "food-drink", subcategoryId: "fast-food", icon: "Sandwich" },
  { label: "Things To Do", categoryId: "things-to-do", icon: "Ticket" },
  { label: "Transport", categoryId: "mobility", icon: "Car" },
  { label: "Grocery", categoryId: "grocery", icon: "ShoppingBasket" },
];

const LATE: Shortcut[] = [
  { label: "Food", categoryId: "food-drink", icon: "Sandwich" },
  { label: "Convenience", categoryId: "grocery", subcategoryId: "convenience", icon: "Store" },
  { label: "Transport", categoryId: "mobility", icon: "Car" },
  { label: "Pharmacy", categoryId: "pharmacy", icon: "Pill" },
  { label: "Safety", categoryId: "safety", icon: "ShieldAlert" },
];

export function shortcutsFor(dayPart: DayPart, weekday: string): Shortcut[] {
  switch (dayPart) {
    case "morning":
      return MORNING;
    case "lunch":
      return LUNCH;
    case "afternoon":
      return AFTERNOON;
    case "evening":
      return weekday === "Fri" || weekday === "Sat" ? WEEKEND_EVENING : EVENING;
    default:
      return LATE;
  }
}

/** The shortcuts for this moment in Johannesburg. */
export function shortcutsNow(now: Date = new Date()): { dayPart: DayPart; shortcuts: Shortcut[] } {
  const { hour, weekday } = localParts(now);
  const dayPart = dayPartFor(hour);
  return { dayPart, shortcuts: shortcutsFor(dayPart, weekday) };
}

/** Re-evaluate contextual shortcuts each minute and when returning to the tab. */
export function subscribeExploreMoment(onChange: () => void): () => void {
  const interval = window.setInterval(onChange, 60_000);
  const onVisible = () => { if (document.visibilityState === "visible") onChange(); };
  window.addEventListener("focus", onChange);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearInterval(interval);
    window.removeEventListener("focus", onChange);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
