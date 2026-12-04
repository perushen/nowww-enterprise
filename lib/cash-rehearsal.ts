import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";

export const CASH_REHEARSAL_PROVIDER = "cash-rehearsal";
export const CASH_FRESHSTOP_VENDOR = "vendor_freshstop_umkomaas";
export const CASH_CAP_CENTS = 30_000;

/** This is not a live flag. It cannot be enabled in production builds or Vercel. */
export function cashRehearsalEnabled() {
  return isLocalDemoAllowed() && process.env.NOWWW_CASH_REHEARSAL === "true";
}

export function loopbackCashRequest(req: Request) {
  return cashRehearsalEnabled() && ["127.0.0.1", "localhost", "[::1]"].includes(new URL(req.url).hostname);
}
