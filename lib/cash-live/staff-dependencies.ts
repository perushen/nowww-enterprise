import { resolveIdentity } from "@/lib/auth/identity";
import { prisma } from "@/lib/prisma";
import { consumeShared } from "@/lib/rate-limit-store";
import { approvedCashTerms } from "./policy";
import { CASH_INTAKE_WIRED, cashRecoveryAllowed } from "./release";
import { liveCashService } from "./service";

export const cashStaffDependencies = {
  requireTerms: () => approvedCashTerms(process.env, new Date()),
  identify: resolveIdentity,
  limit: (key: string) => consumeShared(key, { limit: 15, windowMs: 60_000 }),
  service: liveCashService(prisma),
};

// Remittance may reconcile prior custody after intake closes. Never use this
// dependency set for collection or quote/fulfilment.
const recoveryEnabled=()=>cashRecoveryAllowed(process.env,CASH_INTAKE_WIRED);
export const cashRemitDependencies = {
  ...cashStaffDependencies,
  requireTerms: () => recoveryEnabled() ? undefined : cashStaffDependencies.requireTerms(),
  service: {
    ...cashStaffDependencies.service,
    remit: (...[actor,id,input]:Parameters<typeof cashStaffDependencies.service.remit>) =>
      cashStaffDependencies.service.remit(actor,id,input,recoveryEnabled()),
  },
};
