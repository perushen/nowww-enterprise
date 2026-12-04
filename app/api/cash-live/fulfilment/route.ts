import { cashFulfilmentHandler } from "@/lib/cash-live/fulfilment-http";
import { CASH_INTAKE_WIRED } from "@/lib/cash-live/release";
import { cashStaffDependencies } from "@/lib/cash-live/staff-dependencies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = cashFulfilmentHandler({...cashStaffDependencies,release:CASH_INTAKE_WIRED});
