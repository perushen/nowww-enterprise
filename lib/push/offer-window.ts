import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type OfferNotice={type:string;userId:string;data:unknown};
export async function activeOfferDeadline(
  notice:OfferNotice,
  now=Date.now(),
  db:Pick<Prisma.TransactionClient,"dispatchOffer">=prisma,
):Promise<number|null> {
  if(notice.type!=="JOB_OFFER")return null;
  const data=notice.data;
  if(!data||typeof data!=="object"||!("bookingId" in data)||!("expiresAt" in data)||
     typeof data.bookingId!=="string"||typeof data.expiresAt!=="string")return null;
  const expiry=Date.parse(data.expiresAt);
  if(!Number.isFinite(expiry)||expiry-now<1000)return null;
  const match=await db.dispatchOffer.findFirst({
    where:{bookingId:data.bookingId,status:"OFFERED",expiresAt:new Date(expiry),
      driver:{userId:notice.userId,approvalStatus:"APPROVED",status:"ONLINE"},
      booking:{status:"PENDING",paymentStatus:"PAID",driverId:null,dispatchReady:true,fulfillment:"delivery"}},
    select:{id:true},
  });
  return match ? expiry : null;
}
