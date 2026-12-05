import assert from "node:assert/strict";
import test from "node:test";

/**
 * A build that cannot happen is worse than a slow one.
 *
 * `next build` imports every route module to collect page data. When the Prisma
 * client is constructed while that module is being imported, a missing
 * DATABASE_URL stops the build itself — so a preview deployment without the
 * variable cannot compile, even though nothing it compiles would query
 * anything. The failure reads as "Failed to collect page data for
 * /api/admin/analytics", which points at a route that is not at fault.
 *
 * This suite is the tripwire for that regression. Importing the module must be
 * free; the missing variable must surface on the request that actually needs a
 * database, where the message can be acted on.
 */

const DATABASE_URL = process.env.DATABASE_URL;

test("importing the client does not need a database to be configured", async () => {
  delete process.env.DATABASE_URL;
  delete (globalThis as { prisma?: unknown }).prisma;
  try {
    const { prisma } = await import("../lib/prisma.js");
    assert.ok(prisma, "the module exports nothing");
  } finally {
    if (DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = DATABASE_URL;
  }
});

test("a missing database surfaces on use, with a message that names the variable", async () => {
  delete process.env.DATABASE_URL;
  delete (globalThis as { prisma?: unknown }).prisma;
  try {
    const { prisma } = await import("../lib/prisma.js");
    assert.throws(
      () => (prisma as unknown as Record<string, unknown>).user,
      /DATABASE_URL is not set/,
      "the failure has to be legible, and it has to happen",
    );
  } finally {
    if (DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = DATABASE_URL;
  }
});

test("the test seam still wins, whenever it is installed", async () => {
  delete process.env.DATABASE_URL;
  const seam = { user: { findMany: async () => [{ id: 1 }] } };
  const { prisma } = await import("../lib/prisma.js");
  // Installed *after* the import, which the eager version could never honour.
  (globalThis as unknown as { prisma: unknown }).prisma = seam;
  try {
    const rows = await (prisma as unknown as typeof seam).user.findMany();
    assert.deepEqual(rows, [{ id: 1 }]);
  } finally {
    delete (globalThis as { prisma?: unknown }).prisma;
    if (DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = DATABASE_URL;
  }
});
