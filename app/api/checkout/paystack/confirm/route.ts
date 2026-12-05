import { NextResponse } from "next/server";
import { resolveIdentity } from "@/lib/auth/identity";
import { prisma } from "@/lib/prisma";
import { confirmPaystackPayment } from "@/lib/paystack-payments";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const identity = await resolveIdentity(request);
  if (!identity) return NextResponse.json({error:"Unauthorized"},{status:401});
  const reference = new URL(request.url).searchParams.get("reference");
  if (!reference || !/^[a-zA-Z0-9.=-]{1,100}$/.test(reference)) return NextResponse.json({error:"Invalid payment reference"},{status:400});
  const attempt = await prisma.paystackAttempt.findUnique({where:{reference},include:{booking:true}});
  if (!attempt || attempt.booking.userId !== identity.userId) return NextResponse.json({error:"Payment not found"},{status:404});
  try { return NextResponse.json({ok:true,...await confirmPaystackPayment(reference)},{headers:{"Cache-Control":"no-store"}}); }
  catch { return NextResponse.json({error:"Payment could not be verified. Check Orders before paying again."},{status:502}); }
}
