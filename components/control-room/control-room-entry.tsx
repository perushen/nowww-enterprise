"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";

/**
 * The way into Control Room, shown only when it is switched on.
 *
 * Asked of the server rather than assumed, so a deployment with Control Room
 * off never sends somebody in an emergency to a page that says "not available".
 * It sits below the official numbers wherever it appears, never above them.
 */
export function ControlRoomEntry({ compact = false }: { compact?: boolean }) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/control-room", { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => { if (!cancelled && body?.enabled) setEnabled(true); })
      .catch(() => { /* offline: the official numbers above still work */ });
    return () => { cancelled = true; };
  }, []);
  if (!enabled) return null;
  return (
    <Link href="/help" className={compact ? "safety-action" : "help-choice"} data-control-room-entry>
      <ShieldAlert size={20} aria-hidden />
      <span>
        <b>Request a private responder</b>
        <small>NOWWW Control Room: security, ambulance, towing and more</small>
      </span>
    </Link>
  );
}
