import { resolveIdentity } from "@/lib/auth/identity";
import { cashCustomerHandler } from "@/lib/cash-live/customer-http";
import { CASH_INTAKE_WIRED } from "@/lib/cash-live/release";
import { liveCashService } from "@/lib/cash-live/service";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";
import { enforceShared } from "@/lib/rate-limit-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handler = cashCustomerHandler({
  env: process.env,
  flowProven: CASH_INTAKE_WIRED,
  origin: "https://nowww.co.za",
  identity: resolveIdentity,
  limit: async (req, id) => await enforceShared(req, "checkout", id, "Too many cash checkout requests. Try again shortly."),
  service: liveCashService(prisma),
});
export const GET = observed("/api/checkout/cash-live", handler);
export const POST = observed("/api/checkout/cash-live", handler);
