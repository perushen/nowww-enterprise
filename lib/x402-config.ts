/** This candidate supports test tokens only. It is not an approved live funds flow. */
export const X402_NETWORK = "eip155:84532" as const;
export const X402_ASSET = "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as const;
export const X402_FACILITATOR = "https://x402.org/facilitator" as const;

export type X402Config = {
  mode: "test";
  network: typeof X402_NETWORK;
  asset: typeof X402_ASSET;
  payTo: string;
  origin: string;
  facilitatorUrl: typeof X402_FACILITATOR;
  timeoutMs: number;
  rate: { atomicNumerator: string; zarMinorDenominator: string; source: string; observedAt: string; expiresAt: string };
};
export type X402Readiness = { available: true; config: X402Config } | { available: false; reason: string };

const positiveInteger = (raw: string | undefined) => Boolean(raw && /^[1-9][0-9]{0,29}$/.test(raw));
const address = (raw: string | undefined) => Boolean(raw && /^0x[0-9a-fA-F]{40}$/.test(raw) && !/^0x0{40}$/i.test(raw));
export function x402EnvironmentAllowed(env: Readonly<Record<string, string | undefined>> = process.env) {
  if (env.VERCEL_ENV === "production" || env.NOWWW_X402_ENVIRONMENT !== "test") return false;
  try {
    const url = new URL(env.NEXT_PUBLIC_APP_URL || env.APP_URL || "");
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || /(^|\.)nowww\.co\.za$/i.test(url.hostname)) return false;
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return loopback && ["http:", "https:"].includes(url.protocol) && !env.VERCEL_ENV || env.VERCEL_ENV === "preview" && url.protocol === "https:";
  } catch { return false; }
}

export function readX402Config(env: Readonly<Record<string, string | undefined>> = process.env, now = new Date()): X402Readiness {
  if (!x402EnvironmentAllowed(env)) return { available: false, reason: "Test crypto payments are unavailable in this environment." };
  if (env.NOWWW_X402_ENABLED !== "true") return { available: false, reason: "Test crypto payments are not enabled." };
  if (!address(env.NOWWW_X402_PAY_TO)) return { available: false, reason: "A test receiving address has not been configured." };
  const numerator = env.NOWWW_X402_RATE_ATOMIC_NUMERATOR;
  const denominator = env.NOWWW_X402_RATE_ZAR_MINOR_DENOMINATOR;
  const source = env.NOWWW_X402_RATE_SOURCE?.trim();
  const observed = Date.parse(env.NOWWW_X402_RATE_OBSERVED_AT || "");
  const expires = Date.parse(env.NOWWW_X402_RATE_EXPIRES_AT || "");
  if (!positiveInteger(numerator) || !positiveInteger(denominator) || !source || source.length > 200 || !Number.isFinite(observed) || !Number.isFinite(expires) || observed > now.getTime() || expires <= now.getTime() || expires - observed > 3_600_000) {
    return { available: false, reason: "A current reviewed test conversion rate has not been configured." };
  }
  return { available: true, config: {
    mode: "test", network: X402_NETWORK, asset: X402_ASSET, payTo: env.NOWWW_X402_PAY_TO!,
    origin: new URL(env.NEXT_PUBLIC_APP_URL || env.APP_URL!).origin,
    facilitatorUrl: X402_FACILITATOR, timeoutMs: 15_000,
    rate: { atomicNumerator: numerator!, zarMinorDenominator: denominator!, source, observedAt: new Date(observed).toISOString(), expiresAt: new Date(expires).toISOString() },
  } };
}

/** Rational conversion, rounding up by less than one atomic unit; never floating-point FX. */
export function x402AtomicAmount(zarMinor: number, rate: X402Config["rate"]): string {
  if (!Number.isSafeInteger(zarMinor) || zarMinor < 100 || !positiveInteger(rate.atomicNumerator) || !positiveInteger(rate.zarMinorDenominator)) throw new Error("Invalid test payment amount.");
  const numerator = BigInt(zarMinor) * BigInt(rate.atomicNumerator);
  const denominator = BigInt(rate.zarMinorDenominator);
  const result = (numerator + denominator - BigInt(1)) / denominator;
  if (result <= BigInt(0) || result > (BigInt(1) << BigInt(256)) - BigInt(1)) throw new Error("Invalid test payment amount.");
  return String(result);
}
