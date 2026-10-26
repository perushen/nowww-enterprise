import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminApi } from "@/lib/auth/admin";
import { enforceShared } from "@/lib/rate-limit-store";
import { reconcileMainnetTransaction, recoverMainnetSettlementWithoutHash } from "@/lib/x402-mainnet-checkout-service";
import { reconcileNowwwTreasuryLedger } from "@/lib/x402-mainnet-merchant-report";
import { mainnetRefundReview, requiresMainnetOperatorReview } from "@/lib/x402-mainnet-refund-review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const respond = (body: unknown,status=200) => NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const valid = /^[a-zA-Z0-9_-]{1,100}$/;
export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const rows = await prisma.x402MainnetIntent.findMany({
    orderBy: {createdAt:"desc"},take:100,
    select: {
      id:true, bookingId:true, status:true, amountCents:true,
      amountAtomic:true, receiver:true, transaction:true, settlementReceipt:true,
      booking: { select:{
        id:true, status:true, paymentStatus:true, paymentProvider:true,
        totalCents:true, creditAppliedCents:true, vendorId:true,
        ledgerEntries:{select:{account:true,amountCents:true,currency:true,reference:true}},
        paymentEvents:{where:{provider:"x402-mainnet"},select:{providerEventId:true,amountCents:true,bookingId:true}},
      }},
    },
  });
  const results = rows.map(i=>{
    const receipt = i.settlementReceipt && typeof i.settlementReceipt === "object" && !Array.isArray(i.settlementReceipt)
      ? i.settlementReceipt as Record<string,unknown> : null;
    const verified = receipt?.independentlyVerified === true;
    const refundReview = mainnetRefundReview({
      bookingStatus:i.booking.status, paymentStatus:i.booking.paymentStatus,
      intentStatus:i.status, independentlySettled:verified,
      originalTransaction:i.transaction,
      // A booking REFUNDED flag is not evidence of an actual USDC return.
    });
    if (i.status !== "PAID") return {
      bookingId:i.bookingId,intentId:i.id,status:i.status,
      transaction:i.transaction,needsReconciliation:true,refundReview,
      note:"Not fully booked; preserve original signed transaction, do not retry settlement.",
      payoutReleaseAuthorized:false,
    };
    const report = reconcileNowwwTreasuryLedger({
      bookingId:i.bookingId,status:i.booking.status,paymentStatus:i.booking.paymentStatus,
      provider:i.booking.paymentProvider,
      totalCents:i.booking.totalCents??NaN,creditCents:i.booking.creditAppliedCents,
      merchantId:i.booking.vendorId,
      intent:{
        status:i.status,amountCents:i.amountCents,amountAtomic:i.amountAtomic,
        receiver:i.receiver,transaction:i.transaction,receiptVerified:verified,
      },
      ledger:i.booking.ledgerEntries,
      providerEvents:i.booking.paymentEvents,
    });
    return {intentId:i.id,status:i.status,transaction:i.transaction,
      ...report,
      needsReconciliation:requiresMainnetOperatorReview(report.reconciled,refundReview),
      refundReview,
    };
  });
  return respond({
    scanned:results.length,exceptions:results.filter(i=>i.needsReconciliation).length,
    rows:results,
    notice:"USDC treasury holdings are not ZAR liquidity; conversion, disbursement and refunds require separate settlement evidence.",
  });
}
/** Repeat only the read-only RPC+ledger reconciliation on the ORIGINAL tx. */
export async function POST(req: Request) {
  const denied=await requireAdminApi(req);
  if (denied) return denied;
  const limited=await enforceShared(req,"checkout","mainnet-admin-reconcile","Too many reconciliation requests.");
  if (limited) return limited;
  let body:unknown;
  try {
    const text=await req.text();
    if (Buffer.byteLength(text,"utf8")>256) return respond({error:"Request too large."},413);
    body=JSON.parse(text);
  } catch {return respond({error:"Invalid JSON."},400);}
  if(!body||typeof body!=="object"||Array.isArray(body)||
    Object.keys(body).length!==1||!("intentId" in body)||
    typeof body.intentId!=="string"||!valid.test(body.intentId))
    return respond({error:"An original intent ID is required."},400);
  const intent=await prisma.x402MainnetIntent.findUnique({
    where:{id:body.intentId},select:{id:true,status:true,transaction:true,bookingId:true},
  });
  if(!intent)return respond({error:"Original payment not found."},404);
  if (!intent.transaction && ["UNKNOWN","SETTLING"].includes(intent.status)) {
    try {
      const confirmed = await recoverMainnetSettlementWithoutHash(intent.id);
      const refreshed = await prisma.x402MainnetIntent.findUnique({
        where: { id: intent.id }, select: { status: true, transaction: true },
      });
      return respond({
        intentId: intent.id, confirmed, status: refreshed?.status ?? "UNKNOWN",
        transaction: refreshed?.transaction ?? null,
        message: confirmed ? "Original Base USDC authorization and ledger verified." :
          "No independently verified original nonce transaction found. Do not retry payment.",
      });
    } catch {
      return respond({intentId:intent.id,
        message:"Original nonce recovery remains uncertain. Do not ask the buyer to pay again."},503);
    }
  }
  if (!intent.transaction || !["UNKNOWN","SETTLED","PAID"].includes(intent.status))
    return respond({intentId:intent.id,status:intent.status,
      message:"No independently reconcilable transaction hash saved. Manual provider investigation required."},409);
  try {
    const confirmed=await reconcileMainnetTransaction(intent.id,intent.transaction);
    const refreshed=await prisma.x402MainnetIntent.findUnique({where:{id:intent.id},select:{status:true}});
    return respond({intentId:intent.id,confirmed,status:refreshed?.status??"UNKNOWN",
      message:"Never re-submit the original authorization."});
  } catch {
    return respond({intentId:intent.id,
      message:"Receipt or accounting remains uncertain. Preserve the original authorization."},503);
  }
}
