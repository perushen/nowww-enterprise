"use client";

import { apiFetch } from "@/lib/store";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * "Message the General" / "Message the store".
 *
 * Opening is idempotent on the server, so pressing this twice lands in the same
 * thread. When the lifecycle does not allow a conversation yet the server says
 * why in words, and that sentence is shown rather than a dead button.
 */
export function ChatOpenButton({
  bookingId,
  kind,
  label,
  variant = "outline",
  className,
}: {
  bookingId: string;
  kind: "CUSTOMER_DRIVER" | "CUSTOMER_MERCHANT";
  label: string;
  variant?: "default" | "outline" | "ghost" | "secondary";
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, kind }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Chat is not available for this order yet");
      router.push(`/chat/${data.conversation.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Chat is not available for this order yet");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <Button variant={variant} size="sm" onClick={() => void open()} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquare className="h-4 w-4" />}
        {label}
      </Button>
      {error ? <p className="mt-1.5 text-xs text-muted" role="status">{error}</p> : null}
    </div>
  );
}
