"use client";
import { apiFetch, useSession } from "@/lib/store";
import { useEffect, useState } from "react";
import { Wallet, Loader2 } from "lucide-react";

type Props = { bookingId: string; className?: string; defaultProvider?: "auto" | "x402" | "x402-mainnet" };
const identityKey = () => {
  const s = useSession.getState();
  return JSON.stringify([s.userId, s.email, s.role]);
};
export function CheckoutButton(props: Props) {
  const userId = useSession(s => s.userId);
  const email = useSession(s => s.email);
  const role = useSession(s => s.role);
  const owner = JSON.stringify([userId,email,role]);
  return <OwnedCheckoutButton key={JSON.stringify([props.bookingId, owner])} {...props} owner={owner} />;
}
/** Review-only x402 link: do not start legacy payments from a browser button. */
function OwnedCheckoutButton({ bookingId, className = "", owner }: Props & { owner: string }) {
  const [ready,setReady] = useState<"x402" | "x402-mainnet" | null>(null);
  const [checking,setChecking] = useState(true);
  const [notice,setNotice] = useState("");
  useEffect(()=>{
    let active=true;
    const c=new AbortController();
    apiFetch("/api/checkout?bookingId="+encodeURIComponent(bookingId),{signal:c.signal,cache:"no-store"})
      .then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||"Checkout status unavailable.");return d;})
      .then(d=>{
        if(!active||identityKey()!==owner)return;
        const a=Array.isArray(d.available)?d.available:[];
        setReady(a.includes("x402")?"x402":a.includes("x402-mainnet")?"x402-mainnet":null);
        setNotice(d.notice||"x402 wallet checkout is not available. Check Orders before retrying.");
      })
      .catch(e=>{if(active&&identityKey()===owner)setNotice(e instanceof Error?e.message:"Could not check payment readiness.");})
      .finally(()=>{if(active&&identityKey()===owner)setChecking(false);});
    return ()=>{active=false;c.abort();};
  },[bookingId,owner]);
  const target=ready?"/checkout/x402"+(ready==="x402-mainnet"?"/mainnet":"")+"?bookingId="+encodeURIComponent(bookingId):null;
  return <div className={"space-y-3 "+className}>
    {checking?<p role="status" className="text-sm text-muted flex items-center justify-center gap-2"><Loader2 className="animate-spin" size={17}/>Checking x402…</p>
      :target?<a className="action-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3" href={target}><Wallet size={17}/>{ready==="x402"?"Review x402 test wallet payment":"Review x402 USDC payment"}</a>
      :<p className="text-xs text-muted text-center">{notice}</p>}
  </div>;
}
