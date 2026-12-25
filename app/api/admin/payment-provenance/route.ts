import { currentRewardSpendMatches } from "@/lib/payment-provenance-server";
import { prisma } from "@/lib/prisma";
import { requireAdminApi } from "@/lib/auth/admin";
import { jsonOk,jsonError } from "@/lib/api";
import { classifyStoredPayment } from "@/lib/payment-provenance";

import {paymentRefundProvenanceSelect,refundProvenance} from "@/lib/payment-refund-provenance";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const TAKE=50, MAX_LEDGER=200;
const header={"Cache-Control":"private, no-store"};
/** Bounded, read-only operator inventory; not a refund, balance clearance or
 * payout authorization. No user details, raw provider references or agent log
 * leave this endpoint. Every aggregate is the observed page only. */
export async function GET(req:Request){
  const denied=await requireAdminApi(req);
  if(denied){denied.headers.set("Cache-Control",header["Cache-Control"]);return denied;}
  const params=new URL(req.url).searchParams;
  const after=params.get("after");
  if(params.getAll("after").length>1||(after!==null&&!/^[A-Za-z0-9_-]{1,160}$/.test(after))||[...params.keys()].some(k=>k!=="after")){
    const refused=jsonError("Invalid reconciliation cursor",400);refused.headers.set("Cache-Control",header["Cache-Control"]);return refused;
  }
  try{
    const rows=await prisma.booking.findMany({
      where:{...(after?{id:{gt:after}}:{}),OR:[{paymentStatus:{in:["PAID","REFUNDED","TEST_PAID","TEST_REFUNDED"]}},{ledgerEntries:{some:{}}},{paymentEvents:{some:{OR:[{status:"NEEDS_REVIEW"},{type:{in:["settlement.snapshot_review","settlement.snapshot_refund_review"]}}]}}}]},
      orderBy:{id:"asc"},take:TAKE+1,
      select:{...paymentRefundProvenanceSelect,createdAt:true,
        ledgerEntries:{select:{account:true,amountCents:true,currency:true},orderBy:{id:"asc"},take:MAX_LEDGER+1}},
    });
    if(!Array.isArray(rows)||rows.length>TAKE+1||rows.some((row,i)=>!row.id||(after&&row.id<=after)||(i>0&&row.id<=rows[i-1].id)))
      throw new Error("Unverified reconciliation page");
    const page=rows.slice(0,TAKE);
    const inventory=await Promise.all(page.map(async row=>{
      const classified=classifyStoredPayment(row);
      const verdict=classified.kind==="LIVE_VERIFIED"&&!await currentRewardSpendMatches(row)?{kind:"HELD" as const,reason:"REWARD_DEBIT_MISMATCH",chargeCents:null}:classified;
      const refund=refundProvenance(row);
      const entriesComplete=Array.isArray(row.ledgerEntries)&&row.ledgerEntries.length<=MAX_LEDGER&&row.ledgerEntries.every(e=>Number.isSafeInteger(e.amountCents)&&e.currency.toLowerCase()==="zar");
      // Sign is the stored ledger sign, NOT a payable amount. Missing or
      // truncated ledger evidence is null, never silently interpreted as zero.
      const totals=entriesComplete?{
        merchantCents:row.ledgerEntries.filter(e=>e.account==="MERCHANT").reduce((sum,e)=>sum+e.amountCents,0),
        driverCents:row.ledgerEntries.filter(e=>e.account==="DRIVER").reduce((sum,e)=>sum+e.amountCents,0),
        netCents:row.ledgerEntries.reduce((sum,e)=>sum+e.amountCents,0),
      }:null;
      const ledger=totals&&Object.values(totals).every(Number.isSafeInteger)?{...totals,entryCount:row.ledgerEntries.length}:null;
      return {bookingId:row.id,status:row.status,paymentStatus:row.paymentStatus,
        provider:["stripe","paystack","demo","proposal"].includes(row.paymentProvider??"")?row.paymentProvider:"unknown",
        provenance:verdict.kind,reason:verdict.reason,chargeCents:verdict.chargeCents,refundProvenance:refund,
        createdAt:row.createdAt,ledger,requiresReview:(verdict.kind!=="LIVE_VERIFIED"&&!(verdict.kind==="SANDBOX"&&["TEST_PAID","TEST_REFUNDED"].includes(row.paymentStatus)&&ledger?.entryCount===0))||!ledger||refund==="REVIEW_REQUIRED"||
          (row.paymentStatus==="REFUNDED"&&((ledger?.merchantCents??0)!==0||(ledger?.driverCents??0)!==0))};
    }));
    const count={LIVE_VERIFIED:0,SANDBOX:0,HELD:0,CONFLICT:0,UNKNOWN:0};
    for(const row of inventory)count[row.provenance]++;
    return jsonOk({scope:"operator",readOnly:true,checkedAt:new Date().toISOString(),inventory,
      pageCounts:count,hasMore:rows.length>TAKE,nextCursor:rows.length>TAKE?page[page.length-1].id:null},{headers:header});
  }catch{
    const failed=jsonError("Payment reconciliation is unavailable. No financial decision was made.",503);
    failed.headers.set("Cache-Control",header["Cache-Control"]);return failed;
  }
}
