import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { integrationFlags, milestoneReport, validateEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let db: "up" | "down" = "down";
  let dbError: string | undefined;
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = "up";
  } catch (e) {
    db = "down";
    dbError = e instanceof Error ? e.message : "db error";
  }

  const env = validateEnv(false);
  const flags = integrationFlags();
  const milestones = milestoneReport().map((m) =>
    m.id === "prisma" && db === "up"
      ? { ...m, status: "done" as const, detail: "Postgres reachable" }
      : m,
  );

  const done = milestones.filter((m) => m.status === "done").length;
  const total = milestones.length;

  return NextResponse.json({
    ok: db === "up",
    service: "nowww-enterprise",
    version: process.env.npm_package_version || "0.1.0",
    db,
    dbError,
    integrations: flags,
    env: {
      ok: env.ok,
      missingRequired: env.missingRequired,
      missingOptional: env.missingOptional,
    },
    milestones: {
      complete: done,
      total,
      percent: Math.round((done / total) * 100),
      items: milestones,
    },
    time: new Date().toISOString(),
  });
}
