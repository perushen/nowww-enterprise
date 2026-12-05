import Link from "next/link";
import { ArrowUpRight, CircleHelp, Clock3, CreditCard, MapPin, Radio, WifiOff } from "lucide-react";
import { closedRidePaymentLine, type RideRequestPhase } from "@/lib/ride/request-progress";
import css from "./pickup-brief.module.css";

const state = {
  payment: ["Payment needed", "Finish payment to look for a General.", "Your ride request is saved. Use the payment button below to continue this same request.", CreditCard],
  checking_payment: ["Payment pending", "Checking your payment.", "We haven’t confirmed your payment yet. Check its status before trying to pay again.", CreditCard],
  queued: ["Request received", "Getting your ride ready.", "A General hasn’t been assigned. We’ll show the search here when it starts.", Clock3],
  searching: ["Matching", "Looking for a General.", "We’ll show your General and their pickup ETA here once someone accepts.", Radio],
  paused: ["Ride on hold", "Ride requests are paused.", "We aren’t looking for a General right now. Check this request or contact support.", Clock3],
  no_match: ["Search ended", "No General accepted in time.", "This ride was cancelled. You can review a new fare when you’re ready.", Clock3],
  offline: ["Connection interrupted", "Ride update unavailable.", "This request may still be active. We’ll check again when you reconnect; don’t start another ride yet.", WifiOff],
} as const;

export function RideRequestProgress({ phase, testMode, pickup, destination, fare, paymentStatus, onRetry }: {
  phase: RideRequestPhase; testMode: boolean; pickup?: string; destination?: string;
  fare?: string; paymentStatus?: string; onRetry?: () => void;
}) {
  const [label, title, detail, Icon] = state[phase];
  const closed = phase === "no_match";
  const refund = closed ? closedRidePaymentLine(paymentStatus) : null;
  return <section className={`card-surface ${css.panel}`} aria-label="Ride request status">
    <header className={css.head}>
      <div className={css.kicker}>
        <span className={css.state}><Icon size={16} aria-hidden="true"/>{label}</span>
        {testMode && <span className={css.test}>Test ride</span>}
      </div>
      <div className={css.estimate} role="status">
        <h2>{title}</h2><p>{detail}</p>
      </div>
    </header>
    <div className={css.body}>
      <div className={css.routeSummary}>
        <p><MapPin size={16} aria-hidden="true"/><span><small>Pickup</small>{pickup || "Your confirmed pickup point"}</span></p>
        <p><ArrowUpRight size={16} aria-hidden="true"/><span><small>Destination</small>{destination || "Your confirmed destination"}</span></p>
      </div>
      {refund && <p className={css.next} role="status">{refund}</p>}
    </div>
    <div className={css.actions}>
      {closed && <Link href="/ride" onClick={onRetry} className={css.requote}>Review a new fare</Link>}
      <Link href="/support"><CircleHelp size={16} aria-hidden="true"/>Ride help</Link>
    </div>
    {fare && <p className={css.fare}><span>{closed ? "Fare on cancelled ride" : "Ride fare"}</span><strong>{fare}</strong></p>}
  </section>;
}
