import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, PRIVACY_EMAIL, DELETION_REQUEST_URL } from "@/components/site/legal-page";

export const metadata: Metadata = {
  title: "Data deletion instructions | nowww",
  description: "Request deletion of your nowww account, Noah conversations or WhatsApp data without signing in.",
  alternates: { canonical: "https://nowww.co.za/data-deletion" },
  robots: { index: true, follow: true },
};

export default function DataDeletionPage() {
  return <LegalPage title="Request data deletion" summary="You can request deletion of your nowww account or information shared with Noah, including through WhatsApp.">
    <section><h2>Send your request</h2>
      <ol><li>Email <a href={DELETION_REQUEST_URL}>{PRIVACY_EMAIL}</a> with the subject <strong>Delete my nowww data</strong>. This works without a nowww account or sign-in.</li>
        <li>Include the email address on your nowww account, or the WhatsApp number used to contact Noah, with its country code. If possible, send the request from your account email.</li>
        <li>Tell us whether you want to delete your account, WhatsApp conversation information, or specific data. Include enough detail to identify it, but do not send passwords, one-time codes, card details or identity-document copies.</li></ol>
      <p>If you are signed in, you can instead open <Link href="/support">Support</Link>, choose &ldquo;Something else&rdquo; and use &ldquo;Delete my data&rdquo; as the subject.</p>
    </section>
    <section><h2>What happens next</h2>
      <p>We review requests manually and may ask for proportionate proof that you control the account or WhatsApp number. We then remove or anonymise information that can be deleted and explain the outcome. Submitting a request does not immediately delete the account.</p>
      <p>Some information may need to remain for legal or financial record-keeping, fraud prevention, unresolved orders or disputes. We will explain any relevant limits and any further steps needed. There is no universal retention period for all records.</p>
    </section>
    <section><h2>WhatsApp and other providers</h2>
      <p>Unlinking WhatsApp from nowww disconnects the account link; it does not erase existing service records. Deleting a chat on your phone does not delete information already received by nowww. Use the request above to ask us to delete that information.</p>
      <p>This process covers information held by nowww. To remove information held independently by WhatsApp/Meta, your payment provider or another business, use that provider&apos;s privacy controls or request process.</p>
      <p>Read our <Link href="/privacy">privacy policy</Link> for the information we collect, how it is used and your rights.</p>
    </section>
  </LegalPage>;
}
