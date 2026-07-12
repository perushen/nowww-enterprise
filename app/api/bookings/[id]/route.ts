import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  if (!id) return jsonError("id required", 400);

  try {
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        user: { select: { name: true, email: true, phone: true } },
        driver: {
          include: { user: { select: { name: true } } },
        },
      },
    });
    if (!booking) return jsonError("Booking not found", 404);
    return jsonOk({ booking });
  } catch (err) {
    return jsonError(getErrorMessage(err), 500);
  }
}

export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  let body: { status?: string; paymentStatus?: string };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  try {
    const booking = await prisma.booking.update({
      where: { id },
      data: {
        ...(body.status
          ? {
              status: body.status as
                | "PENDING"
                | "ASSIGNED"
                | "IN_PROGRESS"
                | "COMPLETED"
                | "CANCELLED",
            }
          : {}),
        ...(body.paymentStatus
          ? {
              paymentStatus: body.paymentStatus as
                | "UNPAID"
                | "PENDING"
                | "PAID"
                | "FAILED"
                | "REFUNDED",
            }
          : {}),
      },
    });
    return jsonOk({ booking });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Update failed"), 500);
  }
}
