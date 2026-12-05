import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

let cached: PrismaClient | undefined;

/**
 * The client is built on first *use*, not on import.
 *
 * `next build` imports every route module to collect page data, so connecting
 * at import time makes a missing DATABASE_URL a build failure rather than a
 * request failure: a preview deployment without the variable cannot compile,
 * even though nothing it builds would query anything. Deferring it keeps the
 * failure where it belongs — on the request that actually needs a database —
 * and keeps the test seam (`globalThis.prisma`) working, now whether it is
 * installed before or after this module is imported.
 */
function resolveClient(): PrismaClient {
  const seam = globalForPrisma.prisma;
  if (seam) return seam;
  if (!cached) {
    cached = createPrismaClient();
    if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = cached;
  }
  return cached;
}

export const prisma = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = resolveClient() as unknown as Record<string | symbol, unknown>;
    const value = client[property];
    // Prisma's top-level methods ($transaction, $queryRaw) reach for internals
    // that reject a proxy as their receiver, so bind them to the real client.
    return typeof value === "function" ? value.bind(client) : value;
  },
  has(_target, property) {
    return property in (resolveClient() as unknown as object);
  },
  set(_target, property, value) {
    (resolveClient() as unknown as Record<string | symbol, unknown>)[property] = value;
    return true;
  },
});
