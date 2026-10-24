import { Suspense } from "react";
import { AppShell } from "@/components/site/app-shell";
import X402Checkout from "./X402Checkout";

export default function X402CheckoutPage() {
  return <AppShell><main id="main-content" className="container-narrow min-w-0 py-8 sm:py-12">
    <Suspense fallback={<p role="status">Loading test payment…</p>}><X402Checkout /></Suspense>
  </main></AppShell>;
}
