import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { quotedPaymentMode,requireQuotedPaymentMode } from "@/lib/quoted-payment-mode";

type Row={id:string;userId:string;total:number;totalCents:number|null;currency:string;creditAppliedCents:number;aiAgentLog:unknown};
/** Verify the original quote's lane again at provider boundaries, including
 * transport (which has no product lines). Do not compare against a new quote. */
export async function recheckQuotedPaymentMode(original:Row,provider:"stripe"|"paystack",mode:unknown,db:Pick<Prisma.TransactionClient,"booking">=prisma){
 if(quotedPaymentMode(original)==="unbound")return;
 requireQuotedPaymentMode(original,mode);
 const row=await db.booking.findUnique({where:{id:original.id}}).catch(()=>{throw new Error("Could not verify payment mode. Try again shortly.");});
 if(!row||row.id!==original.id||row.userId!==original.userId||row.total!==original.total||row.totalCents!==original.totalCents||
    row.currency!==original.currency||row.creditAppliedCents!==original.creditAppliedCents||
    row.paymentProvider!==provider||!["PENDING","ASSIGNED","IN_PROGRESS","ARRIVED"].includes(row.status)||
    !["UNPAID","PENDING","FAILED"].includes(row.paymentStatus)||quotedPaymentMode(row)!==quotedPaymentMode(original))
  throw new Error("Order changed. Refresh before paying.");
 requireQuotedPaymentMode(row,mode);
}
