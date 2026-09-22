> 13 September update: Company SSO has been removed from the application UI at the owner's request. Public provider settings report Google and Apple disabled. See [magic-link diagnosis](archive/MAGIC_LINK_FIX_2026-09-13.md) for the confirmed localhost redirect issue and remaining settings.

# NOWWW authentication provider activation

Implementation supports Google, Apple and domain-discovered company SAML SSO through the existing Supabase project. Provider activation was requested by the owner but could not be completed: desktop automation fails during initialization and no Supabase management connector is available. Provider enablement could not be verified. No provider credentials were changed.

## Common configuration

Set Supabase Authentication URL Configuration Site URL to https://nowww.co.za. Allow the application callback on https://nowww.co.za/api/auth/callback and https://www.nowww.co.za/api/auth/callback, including the application's next query parameter as supported by Supabase redirect patterns. Configure a separate local/test callback for http://127.0.0.1:3109/api/auth/callback; avoid broad production wildcards. Confirm NEXT_PUBLIC_APP_URL matches the intended public domain before checkout tests.

The application exchanges PKCE codes at /api/auth/callback, synchronizes only a verified identity, then /auth/complete hydrates the browser profile. New/incomplete users continue through /profile and return to their original request. Email collisions with a different auth subject fail closed and require verified account recovery.

## Google

In the owner's Google Cloud project, configure a web OAuth client and consent screen for NOWWW. Register the exact Supabase provider callback shown in the Supabase Google provider panel. Enter its client ID and secret in that provider panel and enable it. Never place the client secret in NEXT_PUBLIC variables or Git.

Official guide: https://supabase.com/docs/guides/auth/social-login/auth-google

## Apple

Use the owner's Apple Developer account to configure Sign in with Apple, a Services ID and the exact Supabase return URL. Configure the provider with the required client identifiers and generated secret using the signing key; keep the signing key outside the repository. Track the secret's expiry and rotate it before expiry. The profile form collects the user's name because the web OAuth flow does not reliably supply it.

Official guide: https://supabase.com/docs/guides/auth/social-login/auth-apple

## Company SSO

Obtain the actual organization's email domain and IdP SAML metadata URL/XML from its administrator. Register that IdP/domain in Supabase SSO. The app calls signInWithSSO with the work-email domain; a domain alone does not grant any app role or admin access. No company IdP/domain has been supplied yet. Consumer Google/Apple login does not require a company IdP.

Official guide: https://supabase.com/docs/guides/auth/enterprise-sso/auth-sso-saml

## Acceptance checks

For each provider, test a new user, returning edited profile, denied consent, expired callback, sign-out, restricted return URL, incomplete profile and role onboarding. Verify both custom domains and email links on a real browser. Test Apple private-relay email. Confirm no role is derived from editable provider metadata. Check provider and application rate limits. Local UI mocks and compilation are not provider-login evidence.
