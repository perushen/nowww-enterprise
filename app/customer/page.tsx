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
  { href: "/ride", label: "Book ride" },
  { href: "/feed", label: "Feed" },
  { href: "/order", label: "Order" },
  { href: "/orders", label: "All orders" },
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
      <div className="mx-auto max-w-md px-4 py-12">
        <h1 className="mb-2 text-3xl font-bold">Customer signup</h1>
        <p className="mb-6 text-gray-400">
          Create your nowww customer account to order and track.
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
          <p className="mt-1 text-gray-400">
            Your personal marketplace home — independent of drivers & merchants.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Link href="/ride" className="card-surface p-5 hover:border-primary/40">
            <p className="font-semibold">Book a ride</p>
            <p className="mt-1 text-xs text-gray-500">Drivers claim independently</p>
          </Link>
          <Link href="/feed" className="card-surface p-5 hover:border-primary/40">
            <p className="font-semibold">Order feed</p>
            <p className="mt-1 text-xs text-gray-500">Merchant catalogue</p>
          </Link>
          <Link href="/order" className="card-surface p-5 hover:border-primary/40">
            <p className="font-semibold">Universal order</p>
            <p className="mt-1 text-xs text-gray-500">AI + multi-service</p>
          </Link>
        </div>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">My bookings</h2>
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
            <div className="card-surface p-8 text-center text-gray-500">
              No bookings yet.{" "}
              <Link href="/ride" className="text-primary">
                Book a ride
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
                    <p className="text-xs text-gray-500">
                      {b.status} · {b.paymentStatus || "UNPAID"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-primary">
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
