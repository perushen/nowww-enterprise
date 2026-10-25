import { Suspense } from "react";
import { AppShell } from "@/components/site/app-shell";
import MainnetCheckout from "./MainnetCheckout";
export default function MainnetCheckoutPage() {
 return <AppShell><main id="main-content" className="container-narrow min-w-0 py-8 sm:py-12">
  <Suspense fallback={<p role="status">Reading original payment…</p>}><MainnetCheckout/></Suspense>
 </main></AppShell>;
}
