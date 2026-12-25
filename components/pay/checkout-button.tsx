"use client";

import {useEffect,useRef,useState} from "react";
import {CreditCard,Loader2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {apiFetch,useSession} from "@/lib/store";
import {reviewedCheckoutAmount,type PrivateCheckoutReceipt} from "@/lib/checkout-receipt";
import {reviewWebCheckout,sameReviewedCheckout} from "@/lib/web-checkout-review";
import {canReviewCustomerPayment,paymentReviewHeld,REVIEW_PAYMENT_MESSAGE} from "@/lib/customer-order-status";
import {safeCheckoutUrl} from "@/lib/checkout-url";

/** The verified current order, not a cached quote, is the amount shown. */
type Props={bookingId:string;booking:unknown;className?:string;defaultProvider?:"stripe"|"paystack"|"auto"};
export function CheckoutButton(props:Props){
 const owner=useSession(s=>s.userId);
 const due=reviewedCheckoutAmount(props.booking);
 if(paymentReviewHeld(props.booking))return <p role="status" className="text-sm">{REVIEW_PAYMENT_MESSAGE}</p>;
 if(!canReviewCustomerPayment(props.booking))return <p role="status" className="text-sm text-muted">Payment eligibility is not verified. Refresh your order.</p>;
 return <AccountCheckoutButton key={owner+":"+props.bookingId+":"+String(due)+":"+String(props.defaultProvider??"auto")} {...props} owner={owner} due={due}/>;
}
function AccountCheckoutButton({owner,bookingId,due,className="",defaultProvider}:Props&{owner:string;due:number|null}){
 const [preview,setPreview]=useState<PrivateCheckoutReceipt|null>(null);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState("");
 const busy=useRef(false),generation=useRef(0),active=useRef(true),pending=useRef<AbortController|null>(null);
 useEffect(()=>{
  active.current=true;
  const invalidate=()=>{generation.current++;pending.current?.abort();pending.current=null;busy.current=false;};
  const unsubscribe=useSession.subscribe((next,previous)=>{if(next.userId!==previous.userId){invalidate();if(active.current){setPreview(null);setLoading(false);setError("");}}});
  return()=>{active.current=false;invalidate();unsubscribe();};
 },[]);
 async function pay(){
  if(!owner||due===null||busy.current||useSession.getState().userId!==owner)return;
  const controller=new AbortController(),run=++generation.current;
  pending.current=controller;busy.current=true;setLoading(true);setError("");
  const current=()=>active.current&&run===generation.current&&useSession.getState().userId===owner&&!controller.signal.aborted;
  try{
   const fresh=await reviewWebCheckout({origin:window.location.origin,owner,bookingId,expectedAmountCents:due,provider:defaultProvider,
     fetcher:apiFetch,isCurrent:current,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30_000)])});
   if(!current())return;
   if(preview&&sameReviewedCheckout(preview,fresh)){
     // The exact same amount, test/live mode, account, provider and attempt
     // was reviewed on screen. A changed response needs a new review.
     window.location.assign(safeCheckoutUrl(fresh.url,fresh.provider));
   }else setPreview(fresh);
  }catch(error){
   if(current()){setPreview(null);setError(error instanceof Error?error.message:"Checkout could not be verified. Refresh your order.");}
  }finally{
   if(current()){pending.current=null;busy.current=false;setLoading(false);}
  }
 }
 return <div className={`space-y-3 ${className}`}>
  {due!==null&&owner?<p className="text-sm">Payable amount: <strong>R {(due/100).toFixed(2)}</strong></p>:<p role="status" className="text-sm text-muted">Sign in and refresh your order to verify the exact amount.</p>}
  {preview&&<p role="status" className="text-sm">{preview.testMode?"Test payment: no real money moves.":"Review complete. Your payment will open securely with "+(preview.provider==="paystack"?"Paystack":"Stripe")+"."}</p>}
  <Button size="lg" className="w-full" onClick={()=>void pay()} disabled={!owner||due===null||loading}>{loading?<Loader2 className="animate-spin" size={17}/>:<CreditCard size={17}/>}
   {loading?"Checking secure payment…":preview?(preview.testMode?"Open test payment":"Open secure payment")+" · R "+(due!/100).toFixed(2):due!==null?"Review payment · R "+(due/100).toFixed(2):"Review payment"}</Button>
  {error&&<p role="alert" className="text-sm text-danger">{error}</p>}
 </div>;
}
