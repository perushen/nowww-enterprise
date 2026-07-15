import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  try {
    const vendors = await prisma.vendor.findMany({
      take: 50,
      include: {
        user: { select: { name: true, email: true } },
        _count: { select: { products: true } },
      },
      orderBy: { businessName: "asc" },
    });
    return jsonOk({ vendors });
  } catch (err) {
    return jsonError(getErrorMessage(err), 500);
  }
}
