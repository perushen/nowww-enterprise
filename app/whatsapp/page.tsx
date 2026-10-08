import { AppShell } from "@/components/site/app-shell";
import { WhatsAppLink } from "@/components/control-room/whatsapp-link";
export const metadata = { title: "Link WhatsApp", robots: { index: false, follow: false } };
export default function WhatsAppPage() {
  return <AppShell><main className="mx-auto max-w-2xl space-y-6 px-5 py-10"><h1 className="text-3xl font-semibold">Your nowww account on WhatsApp</h1><WhatsAppLink purpose="shopping" /></main></AppShell>;
}
