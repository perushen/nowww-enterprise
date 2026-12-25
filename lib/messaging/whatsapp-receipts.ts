import { classifyStoredPayment } from "@/lib/payment-provenance";
import { paymentRefundProvenanceSelect,refundProvenance } from "@/lib/payment-refund-provenance";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { linkedUserId } from "@/lib/messaging/whatsapp-link";
import { appUrl } from "@/lib/env";
import { formatZar } from "@/lib/utils";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const receiptId = (bookingId: string) => hash(`nowww:whatsapp:payment-receipt:${bookingId}`);
type Receipt = { kind: "payment_receipt"; bookingId: string; userId: string; testMode: boolean;verifiedTotalCents?:number };
const payloadOf = (value: unknown): Receipt | null => {
  const receipt = value as Receipt | null;
  return receipt?.kind === "payment_receipt" && typeof receipt.bookingId === "string" && typeof receipt.userId === "string" && typeof receipt.testMode==="boolean" ? receipt : null;
};

/** Save before handing out a payment link. One outbox row per confirmed order. */
export async function prepareWhatsAppReceipt(input: {
  bookingId: string; userId: string; phone: string; timestamp: number; testMode: boolean;
}) {
  const now = new Date();
  const serviceWindowEndsAt = new Date(Math.min(now.getTime(), input.timestamp * 1000) + 86_400_000);
  await prisma.whatsAppInbox.createMany({ data: [{
    id: receiptId(input.bookingId), phoneKey: hash(input.phone), phone: input.phone,
    payload: { kind: "payment_receipt", bookingId: input.bookingId, userId: input.userId, testMode: input.testMode },
    status: "AWAITING_PAYMENT", serviceWindowEndsAt, nextAttemptAt: now, createdAt: now,
  }], skipDuplicates: true });
}

const evidenceSelect={...paymentRefundProvenanceSelect,userId:true} satisfies Prisma.BookingSelect;
/** Recheck ownership, exact live charge, amount and refund state immediately
 * before each outbound attempt. Old ready rows lacking amount proof cannot send. */
export async function canSendWhatsAppReceipt(row:{payload:unknown;phone:string|null}) {
  const accountReply=row.payload as {kind?:string;userId?:unknown}|null;
  if(accountReply?.kind==="account_reply"){
    if(!row.phone||typeof accountReply.userId!=="string")return false;
    const thread=await prisma.whatsAppThread.findUnique({where:{phone:row.phone}});
    return linkedUserId(thread)===accountReply.userId;
  }
  const receipt=payloadOf(row.payload);
  if(!receipt)return accountReply?.kind!=="payment_receipt";
  if(!row.phone||receipt.testMode!==false||!Number.isSafeInteger(receipt.verifiedTotalCents))return false;
  const [thread,booking]=await Promise.all([
    prisma.whatsAppThread.findUnique({where:{phone:row.phone}}),
    prisma.booking.findUnique({where:{id:receipt.bookingId},select:evidenceSelect}),
  ]);
  return linkedUserId(thread)===receipt.userId&&booking?.id===receipt.bookingId&&booking.userId===receipt.userId&&
    booking.paymentStatus==="PAID"&&booking.status!=="CANCELLED"&&booking.totalCents===receipt.verifiedTotalCents&&
    classifyStoredPayment(booking).kind==="LIVE_VERIFIED"&&refundProvenance(booking)==="NOT_RECORDED";
}

/** The payment handler may run before its event is marked PROCESSED. Leave an
 * unproven PAID receipt dormant; recovery can activate once evidence commits. */
export async function activateWhatsAppReceipt(bookingId:string){
  const row=await prisma.whatsAppInbox.findUnique({where:{id:receiptId(bookingId)}});
  const receipt=payloadOf(row?.payload);
  if(!row||row.status!=="AWAITING_PAYMENT"||row.serviceWindowEndsAt<=new Date())return false;
  const suppress=async()=>{
    await prisma.whatsAppInbox.updateMany({where:{id:row.id,status:"AWAITING_PAYMENT"},
      data:{status:"SUPPRESSED",phone:null,payload:Prisma.DbNull,reply:null,completedAt:new Date(),lastError:"receipt_identity_or_payment_unverified"}});
    return false;
  };
  if(!receipt||receipt.bookingId!==bookingId||!row.phone)return suppress();
  const [booking,thread]=await Promise.all([
    prisma.booking.findUnique({where:{id:bookingId},select:evidenceSelect}),
    prisma.whatsAppThread.findUnique({where:{phone:row.phone}}),
  ]);
  if(!booking||booking.id!==bookingId||booking.userId!==receipt.userId||linkedUserId(thread)!==receipt.userId)return suppress();
  if(booking.status==="CANCELLED"||["REFUNDED","TEST_PAID","TEST_REFUNDED"].includes(booking.paymentStatus))return suppress();
  if(booking.paymentStatus!=="PAID")return false;
  if(receipt.testMode!==false||refundProvenance(booking)!=="NOT_RECORDED")return suppress();
  const verdict=classifyStoredPayment(booking);
  if(verdict.kind!=="LIVE_VERIFIED"){
    // Do not consume the legitimate event while its provider handler commits.
    // A contradictory, sandbox or terminal unmatched event is not retryable.
    if(verdict.kind!=="UNKNOWN"||booking.paymentEvents.some(event=>event.status==="PROCESSED"))return suppress();
    return false;
  }
  if(!Number.isSafeInteger(booking.totalCents)||booking.totalCents===null)return suppress();
  const amount=booking.totalCents;
  const reply=`Payment confirmed. Order total: ${formatZar(amount/100)}.\nOrder ${bookingId}. Follow your order here: ${appUrl()}/track/${encodeURIComponent(bookingId)}`;
  const result=await prisma.whatsAppInbox.updateMany({where:{id:row.id,status:"AWAITING_PAYMENT"},
    data:{status:"READY",reply,payload:{...receipt,verifiedTotalCents:amount},nextAttemptAt:new Date()}});
  return result.count===1;
}

/** Recover a paid-but-not-activated receipt without blocking newer chat turns. */
export async function recoverWhatsAppReceipts() {
  // Addresses and signed account quotes have no purpose in an inactive chat after a day.
  await prisma.$executeRaw`
    UPDATE "WhatsAppThread" SET "flow" = "flow" - 'checkout'
    WHERE "flowAt" <= NOW() - INTERVAL '24 hours'
      AND "flow"->>'kind' = 'noah' AND "flow" ? 'checkout'
  `;
  await prisma.whatsAppInbox.updateMany({ where: { status: "AWAITING_PAYMENT", serviceWindowEndsAt: { lte: new Date() } },
    data: { status: "EXPIRED", phone: null, payload: Prisma.DbNull, completedAt: new Date(), lastError: "service_window_expired" } });
  const rows = await prisma.$queryRaw<Array<{ bookingId: string }>>`
    SELECT b."id" AS "bookingId" FROM "WhatsAppInbox" m
    JOIN "Booking" b ON b."id" = (m."payload"->>'bookingId')
    WHERE m."status" = 'AWAITING_PAYMENT' AND m."payload"->>'kind' = 'payment_receipt'
      AND m."serviceWindowEndsAt" > NOW()
      AND (b."status" = 'CANCELLED' OR b."paymentStatus" IN ('REFUNDED','TEST_PAID','TEST_REFUNDED')
        OR (b."paymentStatus" = 'PAID' AND (m."payload"->'testMode' IS DISTINCT FROM 'false'::jsonb
          OR NOT EXISTS (SELECT 1 FROM "WhatsAppThread" t WHERE t."phone"=m."phone" AND t."userId"=m."payload"->>'userId' AND t."linkedAt" IS NOT NULL)
          OR EXISTS (SELECT 1 FROM "PaymentEvent" e WHERE e."bookingId"=b."id" AND
            (e."status"='NEEDS_REVIEW' OR (e."status"='PROCESSED' AND e."type" IN
              ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.confirmed_by_client','charge.success','charge.test_success'))
              OR (e."status"<>'IGNORED' AND (e."type"='charge.refunded' OR e."type" LIKE 'refund.%')))))))
    ORDER BY m."sequence" LIMIT 20
  `;
  let activated = 0;
  for (const row of rows) if (await activateWhatsAppReceipt(row.bookingId)) activated++;
  return activated;
}
