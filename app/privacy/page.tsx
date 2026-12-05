import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, PRIVACY_EMAIL, PRIVACY_REQUEST_URL } from "@/components/site/legal-page";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How the nowww app, nowww.co.za and Noah handle privacy, including location, orders, payments and account deletion.",
  alternates: { canonical: "https://nowww.co.za/privacy" },
  robots: { index: true, follow: true },
};

export default function PrivacyPage() {
  return <LegalPage title="Privacy policy"
    summary="How we handle your information in the nowww app, on nowww.co.za and when you contact Noah."
    revision={{ date: "2026-12-05", label: "5 December 2026" }}>
    <nav aria-label="On this page"><ul>
      <li><a href="#information">Information we collect</a></li>
      <li><a href="#permissions">App permissions</a></li>
      <li><a href="#sharing">Who receives it</a></li>
      <li><a href="#whatsapp">WhatsApp and Noah</a></li>
      <li><a href="#rights">Your rights</a></li>
      <li><a href="#contact">Contact us</a></li>
    </ul></nav>
    <section id="about"><h2>1. Who we are</h2>
      <p>nowww is a South African service. This policy covers the nowww mobile app, our website at <a href="https://nowww.co.za">nowww.co.za</a>, Noah, our WhatsApp integration, and customer, merchant and General (driver or delivery partner) services. For questions or privacy requests, email <a href={PRIVACY_REQUEST_URL}>{PRIVACY_EMAIL}</a>.</p>
      <p>Other businesses, including merchants, payment providers and WhatsApp, also process information under their own privacy policies. This policy explains our handling of information, including information received through those services.</p>
    </section>
    <section id="information"><h2>2. Information we collect</h2><ul>
      <li><strong>Account and contact details:</strong> your name, email address, phone number, account identifiers, role, saved addresses and sign-in information. Authentication providers manage passwords and sign-in credentials.</li>
      <li><strong>Orders and services:</strong> requests, selected products, bookings, delivery or collection details, location you supply, order history, payment references, refunds, rewards and referral records.</li>
      <li><strong>Conversations and support:</strong> messages to Noah, WhatsApp messages and phone number, conversation state, account-linking information, support requests, attachments you submit and communications about your orders.</li>
      <li><strong>Partner onboarding:</strong> business details and documents supplied for merchant or General verification, such as identity, licence, vehicle, business registration, banking or regulated-goods documents. We collect these where relevant to the service or verification process.</li>
      <li><strong>Device and usage information:</strong> technical request logs, IP addresses and app or browser information where logged by our infrastructure, authentication events, notification permissions and push-device tokens.</li>
    </ul><p>Please share only information needed for your request. Do not put passwords, payment-card details, identity documents or unnecessary sensitive information in a Noah or WhatsApp conversation. Requests about dietary needs, health or safety may reveal sensitive information if you choose to include it.</p></section>
    <section id="purposes"><h2>3. Why we use information</h2>
      <p>We use information to create and secure accounts, answer requests, offer relevant options, arrange and fulfil orders or bookings, process payments and refunds, verify partners, provide support, send requested service notifications and prevent fraud or abuse. We also use service records to understand performance and improve reliability.</p>
      <p>Depending on the activity, processing is necessary to provide the service you request or perform a contract, meet a legal obligation, protect a legitimate interest, or act on your consent. Optional permissions can be withdrawn through your device or browser. Withdrawing permission may limit the feature that needs it. Marketing communications require an appropriate permission or other lawful basis and an available opt-out.</p>
    </section>
    <section id="permissions"><h2>App permissions and device data</h2>
      <p><strong>Customer location.</strong> If you choose to share your device location, we use it to help find an address or place a pickup or delivery pin. Where offered, you can enter an address or choose a pin without sharing your device location.</p>
      <p><strong>General location.</strong> When a General goes online, the app reports location to NOWWW to check availability for nearby jobs. If the General grants background permission, reporting can continue when the app is not on screen. During an assigned job we share relevant live location with that customer for tracking. You can stop reporting by going offline, signing out or revoking location permission. Without background access, location updates can pause when the app is not open.</p>
      <p><strong>Photos and files.</strong> Generals and merchants can choose files or images to submit for verification. We receive the items you deliberately submit, not your photo library.</p>
      <p><strong>Notifications.</strong> If you allow push notifications and they are available on your device, we register a device token with your account. You can turn notifications off in your device settings. Full order and account details are viewed after sign-in.</p>
    </section>
    <section id="sharing"><h2>4. Who receives information</h2><ul>
      <li><strong>Merchants and Generals:</strong> the contact, order and location details needed to fulfil your chosen service.</li>
      <li><strong>Infrastructure providers:</strong> services that host the app and store or authenticate data, including Vercel and Supabase, and Resend for email delivery.</li>
      <li><strong>Payment providers:</strong> the configured payment processor, such as Paystack, receives information needed to complete payment. Payment-card entry is handled by the processor; nowww retains transaction references and payment status rather than full card numbers or CVV codes.</li>
      <li><strong>Messaging, maps and AI providers:</strong> Meta/WhatsApp handles WhatsApp communications; Mapbox processes address searches, route endpoints or coordinates when we use its mapping services; Google Cloud Vertex AI may process conversation content when external AI assistance is enabled, as described below.</li>
      <li><strong>Device notifications:</strong> when native push is configured, Expo and the operating system&apos;s notification transport (Apple Push Notification service or Firebase Cloud Messaging) handle the token and generic alert used to signal an update. We do not put names, addresses, order prices or handover codes in these native push alerts.</li>
      <li><strong>Authorised personnel and legal recipients:</strong> people managing support, verification and operations, and authorities or advisers where required by law or necessary to protect rights and investigate abuse.</li>
    </ul><p>We do not sell your personal information. Some providers process or store data outside South Africa. Where we transfer personal information internationally, we seek applicable protection through provider terms and safeguards, a lawful transfer basis, or your consent where required.</p></section>
    <section id="whatsapp"><h2>5. WhatsApp and Noah</h2>
      <p>When you message Noah through WhatsApp, nowww receives your phone number, message content and delivery-related identifiers from Meta. We use these to reply, maintain the conversation, manage pending actions and link your nowww account if you choose to do so. WhatsApp account linking is optional. Disconnecting a link does not delete your account or historical service records.</p>
      <p>Noah can use rule-based assistance and, when enabled, an external AI service through Google Cloud Vertex AI. External assistance receives your message, recent conversation context, the city or area relevant to the request and catalogue context. Personal information you write into those messages can therefore reach that provider. Suggestions require your review; a suggestion is not confirmation of an order or payment.</p>
      <p>The WhatsApp worker clears message payloads and reply content from completed or expired queue jobs and removes short-lived hashed delivery receipts after seven days when cleanup runs. This is not a seven-day deletion rule for all WhatsApp information: conversation state, account links and records connected to orders or support can remain until no longer needed or until a deletion request is reviewed.</p>
      <p>To request deletion of WhatsApp data, follow our public <Link href="/data-deletion">data deletion instructions</Link>. You do not need to sign in to email a request.</p>
    </section>
    <section id="cookies"><h2>6. Cookies, browser storage and permissions</h2>
      <p>We use authentication cookies and browser storage for sign-in sessions, cart or conversation state, and preferences such as appearance. The mobile app uses device storage for preferences and secure storage for sign-in sessions. These support the service and are not described here as advertising trackers. Clearing browser data can sign you out or remove locally saved preferences. You can control location and push-notification permissions in your browser or device settings.</p>
    </section>
    <section id="retention"><h2>7. Retention and security</h2>
      <p>We keep information for as long as needed for its purpose, including active accounts, fulfilment, support, security, dispute resolution and applicable legal or financial record-keeping. Retention varies by record type; closing or unlinking an account does not automatically erase every transaction. When reviewing a deletion request, we explain any information that must be retained and why.</p>
      <p>We use access controls, authenticated service routes and restricted document storage to protect information. No service can guarantee absolute security. Do not share sign-in links or one-time codes. Contact us if you suspect unauthorised access to your nowww information.</p>
    </section>
    <section id="rights"><h2>8. Your rights and choices</h2>
      <p>Subject to applicable law, including South Africa&apos;s Protection of Personal Information Act (POPIA), you may ask to access your personal information, correct inaccurate details, request deletion, object to certain processing or withdraw consent for consent-based processing. We may need proportionate information to verify ownership before acting on a request.</p>
      <p>Email <a href={PRIVACY_REQUEST_URL}>{PRIVACY_EMAIL}</a> or, if you are signed in, open a <Link href="/support">support request</Link>. State the account email or WhatsApp number concerned and what you want us to do. Do not send passwords or card details. Our <Link href="/data-deletion">data deletion page</Link> explains that process.</p>
      <p>You may raise a complaint with South Africa&apos;s <a href="https://inforegulator.org.za/complaints/">Information Regulator</a>. Official <a href="https://inforegulator.org.za/popia-forms/">POPIA request forms</a> are also available.</p>
    </section>
    <section id="children"><h2>9. Children and regulated services</h2>
      <p>Children should not submit identity documents or sensitive information without involvement of a parent or other legally competent person. Age-restricted goods and services may require age or identity verification. A parent or legally competent person can contact us about a child&apos;s information or request its deletion.</p>
    </section>
    <section id="contact"><h2>10. Contact and policy changes</h2>
      <p>Privacy contact: nowww support, South Africa — <a href={PRIVACY_REQUEST_URL}>{PRIVACY_EMAIL}</a>. Include &ldquo;nowww privacy request&rdquo; in the subject. We will review your request and explain the outcome or any additional information needed.</p>
      <p>We may update this policy as the service changes. The date above identifies the current version. Material changes will be communicated through an appropriate service channel where necessary.</p>
    </section>
  </LegalPage>;
}
