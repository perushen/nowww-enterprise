"use client";

import Link from "next/link";
import { PortalShell } from "@/components/portals/portal-shell";
import { DocumentUpload } from "@/components/onboarding/document-upload";

/**
 * Where a General sends their licence, their ID and their disc.
 *
 * Deliberately a page of its own rather than a step inside sign-up. The account
 * has to exist before a document can be stored: the bucket's policies match a
 * path against auth.uid(), so there is nothing to own the folder until the
 * applicant is signed in. Onboarding therefore collects what it can and sends
 * them here, and they can come back to it -- a licence photo taken in bad light
 * gets retaken the next morning, not abandoned mid-form.
 */
export default function DriverDocumentsPage() {
  return (
    <PortalShell
      title="General"
      accent="driver"
      nav={[
        { href: "/driver", label: "Dashboard" },
        { href: "/driver/documents", label: "Documents" },
        { href: "/join", label: "All portals" },
      ]}
    >
      <div className="mx-auto max-w-2xl space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Your documents</h1>
          <p className="mt-1 text-sm text-muted">
            An operator has to see these before you can be approved to drive. A clear photo of the whole
            document is enough — no scanner needed. For your licence, vehicle disc and any Professional Driving Permit, include the printed expiry date if you can read it. An operator checks the file and date before it counts as current.
          </p>
        </div>

        <DocumentUpload />

        <p className="text-xs text-muted">
          Back to your <Link href="/driver" className="text-primary underline">dashboard</Link>.
        </p>
      </div>
    </PortalShell>
  );
}
