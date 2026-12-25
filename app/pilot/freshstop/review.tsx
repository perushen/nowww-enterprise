"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Clock3, MapPin, ReceiptText, ShieldCheck, ShoppingBag } from "lucide-react";
import { Logo } from "@/components/site/logo";
import { ThemeSelector } from "@/components/theme/theme-provider";
import { customerOrderLine, type CustomerOrder } from "@/lib/customer-order-status";
import { apiFetch, useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";
import styles from "./review.module.css";

type Pack = {
  name: string; dropoff: { address: string };
  unitCents: number; deliveryCents: number; totalCents: number;
};
type Quote = Pack & { reviewId: string; expiresAt: string };
type Order = CustomerOrder & { totalCents: number };
type View = { pack?: Pack; quote?: Quote; order?: Order; error?: string };
const path = "/api/pilot/freshstop";
const money = (cents: number) => formatZar(cents / 100);

export default function Review() {
  const owner = useSession(s => s.userId);
  return <Delivery key={owner} owner={owner} />;
}

function Delivery({owner}:{owner:string}) {
  const [view, setView] = useState<View>({});
  const [busy, setBusy] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const inFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { quote, order, error } = view;
  const pack = quote ?? view.pack;

  async function read(signal?: AbortSignal) {
    try {
      const response = await apiFetch(path, { cache: "no-store", signal });
      if (response.status === 403) return { error: "Sign in as the test customer to review this pack." };
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!data.order && !data.pack) return { error: "This pack is unavailable right now. Check again later." };
      return { order: data.order, pack: data.pack };
    } catch {
      return { error: "We couldn’t check your order. Check your connection and try again." };
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void read(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])).then(result => {
      if (!controller.signal.aborted) { setView(result); setBusy(false); }
    });
    return () => controller.abort();
  }, []);

  async function submit() {
    if (inFlight.current || busy || (quote && !accepted)) return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (!pack) {
        setView(await read(AbortSignal.timeout(15000)));
        return;
      }
      const response = await apiFetch(path, {
        method: "POST", signal: AbortSignal.timeout(20000),
        body: JSON.stringify(quote ? { reviewId: quote.reviewId, confirmed: true } : { action: "review" }),
      });
      const data = await response.json();
      if (response.status === 409) {
        const current = await read(AbortSignal.timeout(15000));
        setView(current.order || current.error ? current : { ...current, error: data.error });
      } else if (!response.ok) throw Error();
      else if (quote) {
        if (!data.bookingId) throw Error();
        // Only the server can say what happened after a retry.
        const result = await read(AbortSignal.timeout(15000));
        setView(result.order?.id === data.bookingId ? result :
          { error: "Order recorded. Check Your orders for its latest status." });
      } else {
        if (!data.reviewId || !data.expiresAt) throw Error();
        setView({ quote: data });
      }
    } catch {
      setView({ error: quote
        ? "We lost the reply. Check for your order before trying again."
        : "We couldn’t load this pack. Check your connection and try again." });
    } finally {
      setAccepted(false);
      inFlight.current = false;
      setBusy(false);
      requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
    }
  }

  // The fixture is server-gated to the disposable rehearsal environment.
  // Ordinary Orders never presents a demo-payment action.
  async function simulate() {
    if(!order||order.paymentStatus!=="UNPAID"||inFlight.current||busy||!owner||useSession.getState().userId!==owner)return;
    const id=order.id,amount=order.totalCents;
    if(!Number.isSafeInteger(amount)||amount<=0)return;
    inFlight.current=true; setBusy(true);
    try {
      const response=await apiFetch("/api/checkout",{method:"POST",signal:AbortSignal.timeout(20000),
        body:JSON.stringify({bookingId:id,provider:"demo"})});
      const data=await response.json();
      if(!response.ok||data.mode!=="demo"||data.provider!=="demo"||data.booking?.id!==id||data.booking?.userId!==owner||
        data.booking?.totalCents!==amount||data.booking?.paymentStatus!=="PAID")throw Error();
      if(useSession.getState().userId!==owner)return;
      const next=await read(AbortSignal.timeout(15000));
      if(useSession.getState().userId!==owner)return;
      if(next.order?.id!==id||next.order?.totalCents!==amount||next.order?.paymentStatus!=="PAID")throw Error();
      setView(next);
    } catch {
      if(useSession.getState().userId===owner){
        // Do not tell the customer the simulation failed if the response was lost.
        const next=await read(AbortSignal.timeout(15000));
        if(useSession.getState().userId===owner)setView({...next,error:next.order?.id===id&&next.order?.paymentStatus==="PAID"?undefined:"Could not verify the simulation. Check the saved order before retrying."});
      }
    } finally {
      inFlight.current=false; if(useSession.getState().userId===owner)setBusy(false);
    }
  }

  return <div className={styles.shell}>
    <header className={styles.header}>
      <Logo height={20} />
      <Link href="/orders"><ReceiptText size={17} />Your orders</Link>
      <ThemeSelector />
    </header>
    <main id="main-content" className={styles.main}>
      <div className={styles.cover}>
        <span className={styles.pilot}><ShieldCheck size={16} />Test delivery · No charge</span>
        <div>
          <p className={styles.location}><MapPin size={18} /> Umkomaas, KZN</p>
          <h1>FreshStop</h1>
          <p className={styles.caption}>Illustration only · Pack contents may differ</p>
        </div>
      </div>
      <section className={styles.summary} aria-busy={busy}>
        <div className={styles.stage}>
          {["Pack", "Review", "Order"].map((step, i) => {
            const selected = order ? 2 : quote ? 1 : 0;
            return <span key={step} aria-current={selected === i ? "step" : undefined}>
              <b>{i < selected ? <Check size={14} /> : i + 1}</b>{step}
            </span>;
          })}
        </div>
        <h2 ref={heading} tabIndex={-1}>{order ? "Order received" : quote ? "Review delivery" :
          pack ? "Your pack" : busy ? "Checking orders…" : "Check delivery"}</h2>
        {error && <p role="alert" className={styles.alert}>{error}</p>}
        {order ? <>
          <p role="status">{order.paymentStatus === "UNPAID" ? "Your order is saved. You can simulate payment here without charging real money." : order.paymentStatus==="PAID"?"Local simulation confirmed. No real money moved.":customerOrderLine(order)}</p>
          <div className={styles.total}><span>Ref {order.id.slice(0, 10)}</span><strong>{money(order.totalCents)}</strong></div>
          {order.paymentStatus==="UNPAID"&&<button type="button" className={styles.action} disabled={busy} onClick={()=>void simulate()}> {busy?"Checking simulation…":"Simulate payment (local demo)"} </button>}
          <Link className={styles.action} href={order.paymentStatus === "UNPAID" ? "/orders" : "/track/" + order.id}>
            {order.paymentStatus === "UNPAID" ? "Continue to orders" : "View order"} <ArrowRight size={19} />
          </Link>
        </> : <>
          {pack && <>
            <div className={styles.item}>
              <ShoppingBag aria-hidden="true" />
              <div>{pack.name}<small>Quantity 1</small></div>
              <span>{money(pack.unitCents)}</span>
            </div>
            <div className={styles.item}>
              <MapPin aria-hidden="true" />
              <div>Delivery<small>{pack.dropoff.address}</small></div>
              <span>{money(pack.deliveryCents)}</span>
            </div>
            <div className={styles.total}>Total <strong>{money(pack.totalCents)}</strong></div>
            {quote ? <>
              <p className={styles.time}><Clock3 size={16} /> Confirm by {new Date(quote.expiresAt).toLocaleTimeString("en-ZA", { timeZone: "Africa/Johannesburg" })} SAST</p>
              <label className={styles.accept}><input type="checkbox" checked={accepted} disabled={busy}
                onChange={event => setAccepted(event.target.checked)} />I’ve checked the total and delivery address.</label>
            </> : <p className={styles.note}>You’ll check the price and address before confirming.</p>}
          </>}
          <button type="button" className={styles.action} disabled={busy || (!!quote && !accepted)} onClick={submit}>
            {busy ? "Please wait…" : quote ? "Confirm test delivery" : pack ? "Review one pack" : "Check for my order"}
            <ArrowRight size={19} />
          </button>
        </>}
      </section>
    </main>
  </div>;
}
