import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { SettlementProofDb } from "@/lib/rewards/settlement-proof";
import { verifiedRewardPaymentVerdict,rewardPaymentSelect } from "@/lib/rewards/payment-qualification";

const HISTORY_LIMIT = 500;
export class QualificationHistoryUnavailable extends Error {
  constructor(){super("Reward qualification history is incomplete. Please try again or contact support.");}
}
const select = { ...rewardPaymentSelect, userId:true, type:true, fulfillment:true, createdAt:true } satisfies Prisma.BookingSelect;
type HistoryRow = Prisma.BookingGetPayload<{select:typeof select}>;

/** A bounded, owner-specific history. PAID is a candidate, never a qualifying
 * receipt. An incomplete result must not be mistaken for a first order. */
export async function qualifyingHistory(userId:string, db:SettlementProofDb=prisma) {
  const rows = await db.booking.findMany({
    where:{userId,status:"COMPLETED",paymentStatus:{in:["PAID","REFUNDED"]}},
    select,orderBy:{id:"asc"},take:HISTORY_LIMIT+1,
  });
  if (!Array.isArray(rows) || rows.length>HISTORY_LIMIT ||
      new Set(rows.map(row=>row.id)).size!==rows.length ||
      rows.some(row=>row.userId!==userId || row.status!=="COMPLETED" || !["PAID","REFUNDED"].includes(row.paymentStatus) ||
        !row.id || !(row.createdAt instanceof Date) || !Number.isFinite(row.createdAt.getTime()))) {
    throw new QualificationHistoryUnavailable();
  }
  const verified:HistoryRow[]=[];
  const unresolved:HistoryRow[]=[];
  for (const row of rows) {
    const verdict=await verifiedRewardPaymentVerdict(db,row);
    if(verdict==="QUALIFYING")verified.push(row);
    else if(verdict!=="SANDBOX"&&verdict!=="REFUNDED_VERIFIED")unresolved.push(row);
  }
  return {verified,unresolved};
}
export type QualifyingHistory = Awaited<ReturnType<typeof qualifyingHistory>>;
