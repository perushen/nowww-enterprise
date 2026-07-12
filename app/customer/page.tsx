"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PortalShell } from "@/components/portals/portal-shell";
import { RegisterForm } from "@/components/portals/register-form";
import { Button } from "@/components/ui/button";
import { useSession, apiFetch } from "@/lib/store";
import { formatZar } from "@/lib/utils";

const nav = [
  { href: "/customer", label: "Home" },
  { href: "/agent", label: "Agent" },
  { href: "/ride", label: "Ride" },
  { href: "/feed", label: "Feed" },
  { href: "/order", label: "Order" },
  { href: "/orders", label: "Orders" },
];

export default function CustomerPortalPage() {
  const session = useSession();
  const [bookings, setBookings] = useState<
    Array<{
      id: string;
      type: string;
      status: string;
      total: number;
      paymentStatus?: string;
    }>
  >([]);

  const signedIn = Boolean(session.userId && session.role);

  useEffect(() => {
    if (!signedIn) return;
    void apiFetch("/api/customer/bookings")
      .then((r) => r.json())
      .then((d) => setBookings(d.bookings || []))
      .catch(() => null);
  }, [signedIn, session.userId]);

  if (!signedIn) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 sm:py-16">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
          Customer
        </p>
        <h1 className="mb-2 text-3xl font-bold tracking-tight">Sign up</h1>
        <p className="mb-8 text-sm leading-relaxed text-zinc-500">
          Create your nowww customer account to order, pay and track.
        </p>
        <RegisterForm role="USER" redirectTo="/customer" />
      </div>
    );
  }

  return (
    <PortalShell title="Customer" accent="#00ff9f" nav={nav}>
      <div className="space-y-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            Hi {session.name.split(" ")[0] || "there"}
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Your personal marketplace - rides, beauty, liquor, cannabis and more.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { href: "/agent", title: "Talk to agent", body: "One message, multi-service" },
            { href: "/ride", title: "Book a ride", body: "Uber-style pricing" },
            { href: "/feed", title: "Shop feed", body: "Beauty, liquor, more" },
            { href: "/order", title: "Universal order", body: "Full catalogue" },
          ].map((c) => (
            <Link
              key={c.href}
              href={c.href}
              className="card-surface p-5 transition hover:border-primary/40"
            >
              <p className="font-semibold tracking-tight">{c.title}</p>
              <p className="mt-1 text-xs text-zinc-500">{c.body}</p>
            </Link>
          ))}
        </div>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">My bookings</h2>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void apiFetch("/api/customer/bookings")
                  .then((r) => r.json())
                  .then((d) => setBookings(d.bookings || []))
              }
            >
              Refresh
            </Button>
          </div>
          {bookings.length === 0 ? (
            <div className="card-surface p-8 text-center text-sm text-zinc-500">
              No bookings yet.{" "}
              <Link href="/agent" className="font-medium text-primary">
                Talk to the agent
              </Link>
            </div>
          ) : (
            <ul className="space-y-2">
              {bookings.map((b) => (
                <li
                  key={b.id}
                  className="card-surface flex flex-wrap items-center justify-between gap-2 p-4"
                >
                  <div>
                    <p className="font-medium">{b.type}</p>
                    <p className="text-xs text-zinc-500">
                      {b.status} · {b.paymentStatus || "UNPAID"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums text-primary">
                      {formatZar(b.total)}
                    </span>
                    <Link href={`/track/${b.id}`}>
                      <Button size="sm" variant="outline">
                        Track
                      </Button>
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PortalShell>
  );
}
