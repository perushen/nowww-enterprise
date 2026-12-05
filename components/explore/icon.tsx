import { PolishedIcon } from "@/components/ui/polished-icon";
import {
  Apple, Baby, BatteryWarning, Beef, Bike, Cake, Car, CarFront, CircleHelp, Coffee, Croissant, Dumbbell, Fish, Flame,
  Flower2, Fuel, Gift, Hammer, HeartPulse, Hotel, Laptop, Leaf, Package, PartyPopper, Pill, Plane, Popcorn, Sandwich,
  Scissors, ShieldAlert, Shirt, ShoppingBasket, Smartphone, Snowflake, Sofa, Soup, Sparkles, Stethoscope, Store, Ticket,
  Truck, UtensilsCrossed, Wine, Wrench, Carrot, type LucideIcon,
} from "lucide-react";

/**
 * The taxonomy names its icons as strings so it stays plain data, testable
 * without React. This is the one place those names become components; an
 * unknown name shows a neutral mark rather than breaking the page.
 */
const ICONS: Record<string, LucideIcon> = {
  Apple, Baby, BatteryWarning, Beef, Bike, Cake, Car, CarFront, Carrot, Coffee, Croissant, Dumbbell, Fish, Flame, Flower2,
  Fuel, Gift, Hammer, HeartPulse, Hotel, Laptop, Leaf, Package, PartyPopper, Pill, Plane, Popcorn, Sandwich, Scissors,
  ShieldAlert, Shirt, ShoppingBasket, Smartphone, Snowflake, Sofa, Soup, Sparkles, Stethoscope, Store, Ticket, Truck,
  UtensilsCrossed, Wine, Wrench,
};

export function ExploreIcon({ name, size = 20, className, raised = false }: { name: string; size?: number; className?: string; raised?: boolean }) {
  const Icon = ICONS[name] ?? CircleHelp;
  if (raised) return <PolishedIcon icon={Icon} className={"explore-icon-compact " + (className ?? "")} />;
  return <Icon size={size} className={className} aria-hidden />;
}

/** The same sculpted material and glyph treatment used on the home page. */
export function ExploreSculptedIcon({ name, categoryId }: { name: string; categoryId: string }) {
  const tone = ["food-drink", "home", "services", "things-to-do"].includes(categoryId) ? "peach"
    : ["automotive", "electronics", "mobility", "travel", "safety"].includes(categoryId) ? "blue"
    : ["beauty", "flowers-gifts", "fashion"].includes(categoryId) ? "rose" : "mint";
  return <PolishedIcon icon={ICONS[name] ?? CircleHelp} tone={tone} />;
}
