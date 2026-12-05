import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        createdAt: true,
        _count: { select: { bookings: true } },
      },
    });
    return jsonOk({ users });
  } catch (err) {
    return jsonError(getErrorMessage(err), 500);
  }
}
