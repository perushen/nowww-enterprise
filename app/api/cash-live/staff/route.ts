import { resolveIdentity } from "@/lib/auth/identity";
import { prisma } from "@/lib/prisma";
import { CASH_INTAKE_WIRED } from "@/lib/cash-live/release";
import { cashStaffView } from "@/lib/cash-live/staff-view";
import { staffReadHandler } from "@/lib/cash-live/staff-view-http";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const GET=staffReadHandler({env:process.env,release:CASH_INTAKE_WIRED,identity:resolveIdentity,view:cashStaffView(prisma,process.env)});
