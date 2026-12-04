import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CheckedItem = { id: string; name: string; price: number };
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
  const result = await prisma.product.updateMany({
    where:{vendorId:vendor.id,priceConfirmed:false,OR:items.map(({id,name,price})=>({id,name,price}))},
    data:{priceConfirmed:true,available:true},
  });
  if(!result.count)return jsonError("None of those unconfirmed products still match. Refresh the catalogue before confirming.",409);
  return jsonOk({confirmed:result.count});
}
