import Link from "next/link";
import { AppShell } from "@/components/site/app-shell";
import { WhatsAppLink } from "@/components/control-room/whatsapp-link";
import { publicWhatsAppNumber } from "@/lib/messaging/whatsapp-business-number";

export const metadata = { title: "Noah on WhatsApp", robots: { index: false, follow: false } };
export const revalidate = 300;

export default async function WhatsAppPage() {
  const business = await publicWhatsAppNumber();
  return (
    <AppShell>
      <main className="mx-auto max-w-2xl space-y-6 px-5 py-10">
        <h1 className="text-3xl font-semibold">Noah on WhatsApp</h1>
        {business ? (
          <a className="action-primary" href={`https://wa.me/${business}`}>Message Noah</a>
        ) : (
          <div className="space-y-3">
            <p>WhatsApp chat is temporarily unavailable.</p>
            <Link className="action-primary" href="/agent">Chat with Noah here</Link>
          </div>
        )}
        <nav aria-label="Continue on the website" className="space-y-3">
          <h2 className="text-lg font-semibold">Continue on the website</h2>
          <div className="help-actions">
            <Link className="action-secondary" href="/explore">Browse shops</Link>
            <Link className="action-secondary" href="/ride">Request a ride</Link>
          </div>
        </nav>
        <WhatsAppLink purpose="shopping" canLink={Boolean(business)} />
      </main>
    </AppShell>
  );
}
