# Magic-link diagnosis and application changes — 13 September 2026

## Observed on the live service

- The owner reported an error when sending a magic link.
- A single real request submitted through the production sign-in form using the owner email was accepted and the form displayed its sent notice. Inbox delivery and successful login were not verified; do not treat this as an end-to-end pass. The diagnostic was made in an isolated browser, so the owner should request a fresh link in their own browser after configuration is corrected.
- Public Supabase settings report email enabled, signup enabled, email confirmation required, Google disabled and Apple disabled.
- Invalid-token probes for BOTH https://nowww.co.za/api/auth/callback?next=%2Forders and https://www.nowww.co.za/api/auth/callback?next=%2Forders returned a redirect to http://localhost:3000 with otp_expired. This demonstrates the current redirect configuration rejects the requested production callback and falls back to localhost.
- No management token or service-role key is configured locally. Browser dashboard automation failed to initialize (sandbox helper ACL error), so settings could not be changed. SMTP configuration could not be inspected. No authentication protections were disabled.

## Application changes

Company SSO was removed from sign-in and onboarding copy. Magic-link requests now have a 60-second resend cooldown after success or throttling and distinct messages for sending limits, unavailable recipient addresses, SMTP failures and expired links. Callback verification accepts both existing PKCE codes and email/signup/magiclink token hashes, rejects unsupported or ambiguous inputs, requires a verified user and session, and restricts return destinations. Profile synchronization takes place on /auth/complete after cookies are saved, instead of consuming a fresh link again when profile storage fails. Token-bearing callback responses are no-store and no-referrer.

## Required Supabase configuration (still outstanding)

Project: aqqpyfntmpjvonyfaimy
Dashboard: https://supabase.com/dashboard/project/aqqpyfntmpjvonyfaimy/auth/url-configuration

Set Site URL to https://nowww.co.za.
Add the exact callbacks and query-bearing patterns:

- https://nowww.co.za/api/auth/callback
- https://nowww.co.za/api/auth/callback?next=**
- https://www.nowww.co.za/api/auth/callback
- https://www.nowww.co.za/api/auth/callback?next=**
- https://nowww-enterprise.vercel.app/api/auth/callback
- https://nowww-enterprise.vercel.app/api/auth/callback?next=**

Retain deliberately configured local/test callbacks as needed; do not replace unrelated settings. Re-run the invalid-token redirect probe to verify that each production callback is retained instead of localhost.

Inspect Authentication email/SMTP settings and Auth logs for the user's failed send. The built-in Supabase sender is restricted and heavily rate-limited; public pilot users need a configured production email sender. Do not assume SMTP is configured merely because the owner's address was accepted. Inspect the actual magic-link and signup templates before changing them. A custom token-hash template may link to {{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email for this app's query-bearing callback URLs. Retain PKCE for OAuth.

## Remaining acceptance check

After configuration: request a fresh link through the live form in the actual browser, confirm inbox delivery, open the newest link once in that browser, finish any required profile fields, and verify return to Orders. Verify a returning user, an expired link and both public domains. The code tests are not evidence of inbox delivery or successful production authentication.

Official references:
- https://supabase.com/docs/guides/auth/redirect-urls
- https://supabase.com/docs/guides/auth/auth-email-passwordless
- https://supabase.com/docs/guides/auth/auth-smtp
