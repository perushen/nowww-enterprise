import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";
import { getErrorReason, logEvent } from "@/lib/observability";
import {
  ImportError, MAX_IMPORT_BYTES, allowedCategories, importTemplate, planImport,
} from "@/lib/merchant-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Load a whole catalogue from a CSV.
 *
 * Nothing is written unless every row is good, and the whole set is written in
 * one transaction. A merchant who uploads a file with three bad rows out of
 * four hundred gets those three line numbers back and an unchanged store --
 * rather than three hundred and ninety-seven live products and no way to tell
 * which twelve are missing.
 */

/** The template and this store's permitted categories, so nothing is guessed. */
async function _get(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId } });
  if (!vendor) return jsonError("Complete merchant onboarding first", 404);

  return jsonOk({
    template: importTemplate(),
    categories: allowedCategories(vendor.services),
    maxBytes: MAX_IMPORT_BYTES,
  });
}

async function _post(req: Request, _context: unknown, requestId: string) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);

  // A catalogue load is a large write. Shared rather than per-instance, for
  // the same reason checkout is: a per-instance counter is not a ceiling.
  const limited = await enforceShared(req, "checkout", actor.userId,
    "You have uploaded several catalogues just now. Wait a moment and try again.");
  if (limited) return limited;

  const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId } });
  if (!vendor) return jsonError("Complete merchant onboarding first", 404);

  const text = await req.text();
  if (!text.trim()) return jsonError("Attach a CSV file with your products.", 400);

  let plan;
  try {
    plan = planImport(text, vendor.services);
  } catch (e) {
    if (e instanceof ImportError) return jsonError(e.message, e.status);
    throw e;
  }

  if (plan.problems.length) {
    return Response.json({
      ok: false,
      // Named by line so a person can open the file and go straight there.
      problems: plan.problems.slice(0, 50),
      problemCount: plan.problems.length,
      imported: 0,
      message: `Nothing was imported. Fix ${plan.problems.length === 1 ? "this row" : `these ${plan.problems.length} rows`} and upload the file again.`,
      categories: allowedCategories(vendor.services),
    }, { status: 422 });
  }

  // A dry run, so a merchant can see what a file would do before it does it.
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "true";
  if (dryRun) {
    return jsonOk({ ok: true, wouldImport: plan.products.length, imported: 0, dryRun: true });
  }

  /**
   * Existing names are refused rather than overwritten. An import that quietly
   * changed prices already on sale would be a way to move money without anyone
   * deciding to, and the merchant asked to add a catalogue, not to reprice one.
   * Checked inside the transaction so a concurrent upload cannot slip between.
   */
  try {
    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.product.findMany({
        where: { vendorId: vendor.id },
        select: { name: true },
      });
      const taken = new Set(existing.map((p) => p.name.toLowerCase()));
      const clashes = plan.products.filter((p) => taken.has(p.name.toLowerCase()));
      if (clashes.length) {
        throw new ImportError(
          `${clashes.length === 1 ? "This product is" : `These ${clashes.length} products are`} already in your store: `
            + clashes.slice(0, 10).map((p) => p.name).join(", ")
            + `${clashes.length > 10 ? ", …" : ""}. Remove them from the file, or edit their prices in your store.`,
          409,
        );
      }
      await tx.product.createMany({
        // Spreadsheets describe the assortment, not current store stock or consent.
        data: plan.products.map((p) => ({ ...p, vendorId: vendor.id, available: false, priceConfirmed: false })),
      });
      return plan.products.length;
    });

    return jsonOk({ ok: true, imported: created, awaitingShelfReview: created });
  } catch (e) {
    if (e instanceof ImportError) return jsonError(e.message, e.status);
    // The reason reaches the log with the request id; the merchant is told
    // only what they can act on, and that nothing was written.
    logEvent("error", "catalogue_import_failed", {
      requestId, route: "/api/vendors/products/import", reason: getErrorReason(e),
    });
    return jsonError("That catalogue could not be imported. Nothing was changed. Try again in a moment.", 500);
  }
}

export const GET = observed("/api/vendors/products/import", _get);
export const POST = observed("/api/vendors/products/import", _post);
