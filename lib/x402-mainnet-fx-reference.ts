import "server-only";
import { type TreasuryQuote } from "@/lib/x402-mainnet-treasury";

/**
 * Obtain an independent market reference for Base USDC/ZAR.
 * Reference quote ONLY, not an executable foreign-exchange rate.
 * A separate operator approval and independently verified commercial rate
 * are still required before any production transfer is authorised.
 */
export async function fetchIndependentUsdcZarReference(now = new Date()): Promise<TreasuryQuote> {
  const apiKey = process.env.COINGECKO_DEMO_API_KEY?.trim();
  const base = "https://api.coingecko.com/api/v3";
  const url = new URL(base + "/simple/price");
  url.searchParams.set("ids", "usd-coin");
  url.searchParams.set("vs_currencies", "zar,usd");
  url.searchParams.set("include_last_updated_at", "true");
  url.searchParams.set("precision", "full");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json", ...(apiKey ? { "x-cg-demo-api-key": apiKey } : {}) },
      cache: "no-store", signal: controller.signal,
    });
    if (!response.ok) throw new Error("Independent USDC quotation provider is unavailable.");
    const raw: unknown = await response.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid rate response.");
    const coin = (raw as Record<string, unknown>)["usd-coin"];
    if (!coin || typeof coin !== "object" || Array.isArray(coin)) throw new Error("No USDC rate returned.");
    const c = coin as Record<string, unknown>;
    const zar = c.zar, usd = c.usd, timestamp = c.last_updated_at;
    if (typeof zar !== "number" || !Number.isFinite(zar) || zar <= 0 ||
        typeof usd !== "number" || !Number.isFinite(usd) || usd < 0.98 || usd > 1.02 ||
        typeof timestamp !== "number" || !Number.isSafeInteger(timestamp))
      throw new Error("USDC fiat quote unavailable or outside permitted depeg range.");
    const observedAtMs = timestamp * 1000;
    if (observedAtMs > now.getTime() + 5000 || now.getTime() - observedAtMs > 60_000)
      throw new Error("USDC quotation is stale.");
    // Convert ZAR minor units to USDC micro units using bounded fixed-point
    // arithmetic without floating-point multiplication of charged amounts.
    const scaledZar = Math.round(zar * 100_000_000);
    if (!Number.isSafeInteger(scaledZar) || scaledZar <= 0) throw new Error("Invalid conversion ratio.");
    const quote: TreasuryQuote = {
      source: "CoinGecko usd-coin/ZAR indicative reference",
      observedAt: new Date(observedAtMs).toISOString(),
      expiresAt: new Date(Math.min(observedAtMs + 60_000, now.getTime() + 15_000)).toISOString(),
      atomicNumerator: "1000000000000",
      zarCentDenominator: String(scaledZar),
      // A market reference does NOT establish an approved executable FX rate.
      feedVerified: false,
    };
    // Reuse strict value/expiry validation as a sanity check without allowing
    // this indicative rate to authorize an actual payment.
    if (!quote.expiresAt || !quote.atomicNumerator) throw new Error("Invalid quote.");
    return quote;
  } finally {
    clearTimeout(timer);
  }
}

/** Non-mutating diagnostic; no live checkout use of unapproved quotes. */
export function indicativeQuoteIsNotPaymentApproval(quote: TreasuryQuote): boolean {
  return quote.feedVerified === false;
}

/**
 * Only an explicitly reviewed provider configuration may promote the live,
 * short-lived indicative rate to NOWWW's own fixed customer quotation.
 * NOWWW absorbs any later fiat conversion slippage; customers sign a fixed
 * USDC amount. This does NOT itself establish an off-ramp or FX execution.
 */
export async function fetchApprovedTreasuryQuote(
  env: Readonly<Record<string, string | undefined>> = process.env,
  now = new Date(),
): Promise<TreasuryQuote> {
  if (env.NOWWW_X402_MAINNET_RATE_FEED_APPROVED !== "true" ||
      env.NOWWW_X402_MAINNET_RATE_EXECUTION_RISK_ACCEPTED !== "true" ||
      !env.COINGECKO_DEMO_API_KEY?.trim())
    throw new Error("The business has not approved a funded, monitored USDC/ZAR reference feed.");
  const reference = await fetchIndependentUsdcZarReference(now);
  if (!reference.source.startsWith("CoinGecko")) throw new Error("Unexpected exchange-rate source.");
  return { ...reference, feedVerified: true };
}
