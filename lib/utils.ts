export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export function formatZar(amount: number) {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    minimumFractionDigits: 2,
  }).format(amount);
}

export function formatRelative(date: string | Date) {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleString("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function safeJson<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  return value as T;
}

export type LatLngAddress = {
  address?: string;
  city?: string;
  lat?: number;
  lng?: number;
};

export function asPlace(value: unknown): LatLngAddress | null {
  if (!value || typeof value !== "object") return null;
  return value as LatLngAddress;
}
