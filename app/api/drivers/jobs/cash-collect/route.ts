import { cashStaffDependencies } from "@/lib/cash-live/staff-dependencies";
import { cashStaffHandler } from "@/lib/cash-live/staff-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const POST = cashStaffHandler("collect", cashStaffDependencies);
