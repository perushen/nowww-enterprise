import { matchesQuotedPaymentMode } from "@/lib/quoted-payment-mode";
import { NextResponse } from "next/server";
import { resolveIdentity } from "@/lib/auth/identity";
import { prisma } from "@/lib/prisma";
import { confirmPaystackPayment } from "@/lib/paystack-payments";
import { validCheckoutCents } from "@/lib/checkout-receipt";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const response=await confirm(request);
  response.headers.set("Cache-Control","private, no-store");
  return response;
}
async function confirm(request:Request){
  const query=new URL(request.url).searchParams;
  const scopes=query.getAll("scope");
  if(scopes.length>1||(scopes.length===1&&scopes[0]!=="self"))return NextResponse.json({error:"Invalid checkout scope"},{status:400});
  const self=scopes[0]==="self";
  const identity = await resolveIdentity(request);
  if (!identity) return NextResponse.json({error:"Unauthorized"},{status:401});
  const reference = query.get("reference");
  const bookingId=query.get("bookingId");
  if (!reference || query.getAll("reference").length!==1 || !/^[a-zA-Z0-9.=-]{1,100}$/.test(reference) || (self&&(!bookingId||query.getAll("bookingId").length!==1))) return NextResponse.json({error:"Invalid payment reference"},{status:400});
  const attempt = await prisma.paystackAttempt.findUnique({where:{reference},include:{booking:true}});
  if (!attempt || attempt.booking.userId !== identity.userId || (self&&(attempt.reference!==reference||attempt.bookingId!==bookingId||attempt.booking.id!==bookingId||attempt.booking.paymentProvider!=="paystack"||attempt.booking.stripeSessionId||!validCheckoutCents(attempt.amountCents)||attempt.currency!=="ZAR"||!["test","live"].includes(attempt.mode)))) return NextResponse.json({error:"Payment not found"},{status:404});
  try {
    const verdict=await confirmPaystackPayment(reference,self?{bookingId:attempt.bookingId,ownerId:identity.userId,amountCents:attempt.amountCents,mode:attempt.mode}:undefined);
    if(!matchesQuotedPaymentMode(attempt.booking,verdict.testMode===true?"test":verdict.testMode===false?"live":"unknown"))throw new Error("Unverified payment response");
    if(self&&(verdict.bookingId!==bookingId||verdict.testMode!==(attempt.mode==="test")||!["pending","failed","paid"].includes(verdict.paymentStatus)))throw new Error("Unverified payment response");
    return NextResponse.json({ok:true,...verdict,...(self?{scope:"self",ownerId:identity.userId,authSubject:identity.supabaseId,provider:"paystack",reference,amountCents:attempt.amountCents,currency:"ZAR"}:{})});
  }
  catch { return NextResponse.json({error:"Payment could not be verified. Check Orders before paying again."},{status:502}); }
}
