"use client";

import Link from "next/link";
import { PortalShell } from "@/components/portals/portal-shell";
import { DocumentUpload } from "@/components/onboarding/document-upload";

/**
 * Where a store sends its registration, the owner's ID and its bank letter.
 *
 * A page of its own for the same reason the driver's is: the account has to
 * exist before a document can be stored, because the bucket's policies match a
 * path against auth.uid(). Sign-up collects the store's details and sends them
 * here.
 */
export default function MerchantDocumentsPage() {
  return (
    <PortalShell
      title="Merchant"
      accent="merchant"
      nav={[
        { href: "/merchant", label: "Dashboard" },
        { href: "/merchant/documents", label: "Documents" },
        { href: "/join", label: "All portals" },
      ]}
    >
      <div className="mx-auto max-w-2xl space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Your documents</h1>
          <p className="mt-1 text-sm text-muted">
            An operator has to see these before your store can trade. A clear photo or a PDF of each document is
            enough.
          </p>
        </div>

        <DocumentUpload />

        <p className="text-xs text-muted">
          Back to your <Link href="/merchant" className="text-primary underline">dashboard</Link>.
        </p>
      </div>
    </PortalShell>
  );
}
