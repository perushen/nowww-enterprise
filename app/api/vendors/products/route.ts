import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const vendor = await prisma.vendor.findUnique({
    where: { userId: identity.userId },
  });
  if (!vendor) {
    return NextResponse.json({ products: [] });
  }

  const products = await prisma.product.findMany({
    where: { vendorId: vendor.id },
    orderBy: { name: "asc" },
  });
  return NextResponse.json({ products, vendorId: vendor.id });
}

export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["VENDOR"])) {
    return NextResponse.json({ error: "Merchants only" }, { status: 403 });
  }

  let body: {
    name?: string;
    price?: number;
    category?: string;
    available?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body.name?.trim() || !Number.isFinite(Number(body.price))) {
    return NextResponse.json(
      { error: "name and price required" },
      { status: 400 },
    );
  }

  try {
    const vendor = await prisma.vendor.findUnique({
      where: { userId: identity.userId },
    });
    if (!vendor) {
      return NextResponse.json(
        { error: "Onboard merchant first" },
        { status: 400 },
      );
    }

    const product = await prisma.product.create({
      data: {
        vendorId: vendor.id,
        name: body.name.trim(),
        price: Number(body.price),
        category: body.category?.trim() || "General",
        available: body.available ?? true,
      },
    });
    return NextResponse.json({ product }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err) },
      { status: 500 },
    );
  }
}

export async function PATCH(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["VENDOR"])) {
    return NextResponse.json({ error: "Merchants only" }, { status: 403 });
  }

  let body: {
    id?: string;
    name?: string;
    price?: number;
    category?: string;
    available?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body.id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  try {
    const vendor = await prisma.vendor.findUnique({
      where: { userId: identity.userId },
    });
    if (!vendor) {
      return NextResponse.json({ error: "No vendor" }, { status: 400 });
    }

    const product = await prisma.product.updateMany({
      where: { id: body.id, vendorId: vendor.id },
      data: {
        ...(body.name ? { name: body.name } : {}),
        ...(typeof body.price === "number" ? { price: body.price } : {}),
        ...(body.category ? { category: body.category } : {}),
        ...(typeof body.available === "boolean"
          ? { available: body.available }
          : {}),
      },
    });
    return NextResponse.json({ updated: product.count });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err) },
      { status: 500 },
    );
  }
}
