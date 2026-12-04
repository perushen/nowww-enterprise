import { resolveIdentity } from "@/lib/auth/identity";
import { cashQuoteService } from "@/lib/cash-live/quote";
import { cashQuoteHandler } from "@/lib/cash-live/quote-http";
import { CASH_INTAKE_WIRED } from "@/lib/cash-live/release";
import { prisma } from "@/lib/prisma";
import { consumeShared } from "@/lib/rate-limit-store";
import { roadRoute, transportFare } from "@/lib/transport";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const env=process.env,release=CASH_INTAKE_WIRED;
export const POST=cashQuoteHandler({
  env,release,identify:resolveIdentity,
  limit:key=>consumeShared(key,{limit:12,windowMs:60_000}),
  service:cashQuoteService(prisma,{env,release,route:roadRoute,fee:r=>transportFare(r,"go","DELIVERY")}),
});
