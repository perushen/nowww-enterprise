import { cashRecoveryHandler } from "@/lib/cash-live/recovery-http";
import { CASH_INTAKE_WIRED } from "@/lib/cash-live/release";
import { cashStaffDependencies } from "@/lib/cash-live/staff-dependencies";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const POST=cashRecoveryHandler({...cashStaffDependencies,env:process.env,release:CASH_INTAKE_WIRED});
