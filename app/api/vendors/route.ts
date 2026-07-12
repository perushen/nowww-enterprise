import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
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
