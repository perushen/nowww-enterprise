import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { owedToMerchant } from "@/lib/payouts";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What NOWWW owes this store, and what it has paid, read from the ledger.
 *
 * The console showed seven days of sales and nothing about money owed, so a
 * store could not see its payout without asking. This is the same balance the
 * operator pays from (/api/admin/payouts), read-only: a store sees its own
 * figures and can change nothing here.
 */
export async function GET(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId }, select: { id: true } });
  if (!vendor) return jsonError("Complete merchant onboarding first", 404);

  const [balance, recent] = await Promise.all([
    owedToMerchant(vendor.id),
    prisma.payout.findMany({
      where: { vendorId: vendor.id, recipient: "MERCHANT" },
      orderBy: { paidAt: "desc" },
      take: 10,
      // The bank's reference is theirs to match against their statement; who
      // recorded it and how are the operator's business.
      select: { amountCents: true, currency: true, status: true, paidAt: true, reference: true },
    }),
  ]);
  return jsonOk({ balance, recent });
}
