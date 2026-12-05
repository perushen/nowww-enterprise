import { CASH_FRESHSTOP_VENDOR } from "@/lib/cash-rehearsal";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CheckedItem = { id: string; name: string; price: number };
type CountedItem = CheckedItem & { stockCount:number; expectedStock:number|null };
const countValid = (n:unknown):n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 10000;
function countedItem(item:CheckedItem):item is CountedItem {
  const i = item as Partial<CountedItem>;
  return countValid(i.stockCount) && (i.expectedStock === null || countValid(i.expectedStock));
}
class ShelfChanged extends Error {}
function validItem(item: unknown): item is CheckedItem {
  if (typeof item !== "object" || !item || Array.isArray(item)) return false;
  const i = item as Record<string, unknown>;
  return typeof i.id === "string" && i.id.length > 0 && i.id.length <= 100
    && typeof i.name === "string" && i.name.trim().length >= 2 && i.name.length <= 160
    && typeof i.price === "number" && Number.isFinite(i.price) && i.price >= .5 && i.price <= 100000
    && Math.abs(i.price*100-Math.round(i.price*100)) <= .000001;
}

export async function POST(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId } });
  if (!vendor) return jsonError("Complete merchant onboarding first", 404);

  let body: { items?: unknown; stockVerified?: unknown };
  try { body = await req.json(); } catch { return jsonError("Invalid JSON", 400); }
  const items=body?.items;
  // IDs alone or an old UI action without explicit stock acceptance cannot
  // publish a store's offer. Match the exact acknowledged shelf state.
  if(body?.stockVerified!==true||!Array.isArray(items)||!items.length||items.length>300||
     !items.every(validItem)||new Set(items.map(i=>i.id)).size!==items.length){
    return jsonError("Select in-stock products and confirm their displayed shelf prices.",400);
  }
  if (vendor.id === CASH_FRESHSTOP_VENDOR) {
    if (!items.every(countedItem)) return jsonError("Enter the current whole-number stock count for each selected item. Zero marks it sold out.", 400);
    try {
      const confirmed = await prisma.$transaction(async tx => {
        // Sort row updates so concurrent batches take locks in the same order.
        const ordered = [...items].sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        for (const item of ordered) {
          const updated = await tx.$executeRaw`
            UPDATE "Product" SET "stockRemaining" = ${item.stockCount}, "priceConfirmed" = true, available = ${item.stockCount > 0}
            WHERE id = ${item.id} AND "vendorId" = ${vendor.id} AND name = ${item.name} AND price = ${item.price}
              AND "stockRemaining" IS NOT DISTINCT FROM CAST(${item.expectedStock} AS integer)
          `;
          if (updated !== 1) throw new ShelfChanged();
        }
        return items.length;
      });
      return jsonOk({ confirmed });
    } catch (err) {
      if (err instanceof ShelfChanged) return jsonError("A price or stock count changed. Nothing was saved. Refresh the catalogue and check the latest shelf figures.", 409);
      return jsonError("Shelf counts could not be confirmed. Nothing was saved.", 503);
    }
  }
  const result = await prisma.product.updateMany({
    where:{vendorId:vendor.id,priceConfirmed:false,OR:items.map(({id,name,price})=>({id,name,price}))},
    data:{priceConfirmed:true,available:true},
  });
  if(!result.count)return jsonError("None of those unconfirmed products still match. Refresh the catalogue before confirming.",409);
  return jsonOk({confirmed:result.count});
}
