export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

/**
 * Rands, the same on the server and in every browser: "R 2,650,000.00".
 *
 * Intl's en-ZA data differs by platform. Node renders "R 32,00" and
 * "R 2 650 000,00"; Chromium renders "R 32.00" and "R 2,650,000.00". So any
 * amount rendered on the server came out with a decimal comma, and React
 * flagged a hydration mismatch when the browser disagreed. Built by hand, from
 * whole cents, so both sides print the same characters.
 */
export function formatZar(amount: number) {
  if (!Number.isFinite(amount)) return "R\u00a0—";
  const cents = Math.round(Math.abs(amount) * 100);
  const rands = Math.floor(cents / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const text = `R\u00a0${rands}.${String(cents % 100).padStart(2, "0")}`;
  return amount < 0 && cents > 0 ? `-${text}` : text;
}

export function formatRelative(date: string | Date) {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleString("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

 type LatLngAddress = {
  instructions?: string;
  address?: string;
  city?: string;
  lat?: number;
  lng?: number;
};

export function asPlace(value: unknown): LatLngAddress | null {
  if (!value || typeof value !== "object") return null;
  return value as LatLngAddress;
}
