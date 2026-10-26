import { resolveIdentity } from "@/lib/auth/identity";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/env";
import { ownedPaymentProvider, PaymentRoutingError } from "@/lib/payment-provider-routing";
import { x402CheckoutState, type X402Choice } from "@/lib/x402-only-routing";
import { enforceShared } from "@/lib/rate-limit-store";
import { observed } from "@/lib/observed-route";
import { PILOT_PROPOSAL_NO_ORDERS } from "@/lib/pilot-proposal";
import { ValidationError, only, readJsonObject, requireId } from "@/lib/validate";
import { readX402Config } from "@/lib/x402-config";
import { inspectX402MainnetReadiness } from "@/lib/x402-mainnet-readiness";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });
const configured = () => ({testnet: readX402Config().available, mainnet: inspectX402MainnetReadiness().ready});
const href = (provider: X402Choice, bookingId: string) =>
  appUrl() + "/checkout/x402" + (provider === "x402-mainnet" ? "/mainnet" : "") + "?bookingId=" + encodeURIComponent(bookingId);
/** No new Stripe, Paystack or demo checkout may be opened, even if keys exist. */
const _post = async (req: Request) => {
  let bookingId: string;
  let requested: string;
  try {
    const body = await readJsonObject(req);
    only(body, ["bookingId", "provider"]);
    bookingId = requireId(body, "bookingId", "bookingId");
    if (body.provider != null && typeof body.provider !== "string") return reply({error:"Invalid payment provider."},400);
    requested = typeof body.provider === "string" ? body.provider.trim().toLowerCase() : "auto";
    if (!["auto", "x402", "x402-mainnet"].includes(requested))
      return reply({error:"Only x402 wallet checkout is supported. No alternative payment was started.",available:[]},400);
  } catch (error) {
    return reply({error:error instanceof ValidationError ? error.message : "Invalid checkout request."},400);
  }
  const identity = await resolveIdentity(req);
  if (!identity) return reply({error:"Unauthorized"},401);
  const limited = await enforceShared(req,"checkout",identity.userId,"Too many payment attempts. Check Orders before retrying.");
  if (limited) { limited.headers.set("Cache-Control","private, no-store"); return limited; }
  try {
    const booking = await prisma.booking.findUnique({where:{id:bookingId},include:{paystackAttempt:{select:{id:true}}}});
    if (!booking || booking.userId !== identity.userId) return reply({error:"Booking not found"},404);
    if (["CANCELLED","COMPLETED"].includes(booking.status)||["PAID","REFUNDED"].includes(booking.paymentStatus))
      return reply({error:"This order cannot accept a new payment."},409);
    const original = ownedPaymentProvider(booking);
    if (original && original !== "x402" && original !== "x402-mainnet")
      return reply({error:"This order belongs to a historical payment provider. Check its original payment with support. x402 cannot replace it."},409);
    if (booking.vendorId) {
      const vendor = await prisma.vendor.findUnique({where:{id:booking.vendorId}});
      if (!vendor?.proposalOnly && vendor?.approvalStatus !== "APPROVED") return reply({error:"This merchant cannot accept payments yet."},409);
      if (vendor?.proposalOnly) return reply({error:PILOT_PROPOSAL_NO_ORDERS},409);
    }
    const state = x402CheckoutState(booking,configured());
    const choice = requested === "auto" ? state.available[0] : requested;
    if (!choice || !state.available.includes(choice as X402Choice))
      return reply({error: original ? "The original x402 payment cannot be reopened here. Check Orders before trying again." : "x402 is not ready for this order. No payment has been started.",available:[]},503);
    if (choice === "x402-mainnet" && identity.mode !== "supabase") return reply({error:"Verified sign-in is required for mainnet checkout."},401);
    const provider = choice as X402Choice;
    return reply({mode:provider,provider,testMode:provider==="x402",url:href(provider,bookingId),available:state.available});
  } catch (error) {
    if (error instanceof PaymentRoutingError) return reply({error:error.message},409);
    return reply({error:"Checkout is unavailable. Check the original order before retrying."},503);
  }
};
const _get = async (req: Request) => {
  const params = new URL(req.url).searchParams;
  if (!params.has("bookingId")) {
    const cfg=configured();
    return reply({provider:"x402",mode:cfg.testnet?"test":cfg.mainnet?"live":"unavailable",
      available:[...(cfg.testnet?["x402"]:[]),...(cfg.mainnet?["x402-mainnet"]:[])],
      currency:"zar",notice:"x402 USDC wallet checkout only; card, Apple Pay and Google Pay are not available."});
  }
  let bookingId: string;
  try { bookingId=requireId({bookingId:params.get("bookingId")},"bookingId","bookingId"); }
  catch (err) { return reply({error:err instanceof ValidationError?err.message:"Invalid order."},400); }
  const identity=await resolveIdentity(req);
  if (!identity) return reply({error:"Unauthorized"},401);
  try {
    const booking=await prisma.booking.findUnique({where:{id:bookingId},select:{
      userId:true,paymentProvider:true,stripeSessionId:true,stripePaymentIntentId:true,
      paystackAttempt:{select:{id:true}},paymentStatus:true,status:true,currency:true,aiAgentLog:true}});
    if (!booking || booking.userId!==identity.userId) return reply({error:"Booking not found"},404);
    const state=x402CheckoutState(booking,configured());
    return reply({...state,scope:"booking",currency:booking.currency.toLowerCase(),
      notice:state.mode==="legacy"?"Existing payment needs original-provider reconciliation; do not pay again with x402.":
      state.available.length?"Review x402 wallet authorization before paying.":"x402 wallet payments are not ready for this order."});
  } catch(err) {
    if(err instanceof PaymentRoutingError)return reply({error:err.message},409);
    return reply({error:"Payment status could not be checked. Do not start another payment."},503);
  }
};
export const POST=observed("/api/checkout",_post);
export const GET=observed("/api/checkout",_get);
