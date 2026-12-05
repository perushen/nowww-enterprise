# Customer login

The web auth flow supports password sign-in, email links, email codes when the
email includes one, and configured Google, Apple and X providers. The sign-in
screen reads Supabase's public auth settings; disabled providers are hidden
and cannot be started through the OAuth endpoint.

## Email links and cross-browser returns

Email requests use a separate, non-persistent public client without a PKCE
challenge. OAuth continues to use PKCE with the server's verifier cookie.
New email links can therefore be opened in a different browser from the one
that requested them. Old PKCE email links still need their original browser;
request a new link after this release.

The preferred email templates send a token hash to the app. Opening the URL
shows a confirmation screen. Only the person's confirmation POST verifies the
hash and establishes the session; a scanner fetching the app URL cannot consume
it. The default Supabase ConfirmationURL template also works: its verified
session fragment is removed from the URL, checked server-side, and confirmed
by the person before session cookies are installed. Access and refresh tokens
must belong to the same verified Supabase identity.

The app does not auto-link an existing NOWWW profile to a different Supabase
identity merely because its email matches. An identity conflict needs explicit
operator resolution. Profile-loading failures can be retried with the existing
session on `/auth/complete`, without requesting another email.

## Supabase configuration

In Authentication → URL Configuration, use `https://nowww.co.za` as Site URL.
Allow the callback on both supported hosts, including its query parameters:

- `https://nowww.co.za/api/auth/callback**`
- `https://www.nowww.co.za/api/auth/callback**`

Use exact production hostnames. Add a separate localhost callback only in a
non-production development project. Do not allow arbitrary production domains.

In Authentication → Email Templates, update both Magic Link and Confirm signup
if using the preferred token-hash flow. A template can use the requested redirect
URL, which already preserves the initiating host and return destination:

Magic Link:

```html
<a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=magiclink">Sign in to NOWWW</a>
<p>Or enter this code on the sign-in page: {{ .Token }}</p>
```

Confirm signup:

```html
<a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=signup">Confirm your NOWWW account</a>
<p>Or enter this code on the sign-in page: {{ .Token }}</p>
```

These templates are for requests from the app, whose RedirectTo contains a
query string. Keep the default ConfirmationURL if managing templates separately;
it is supported. Do not combine a PKCE `code` and a `token_hash` in one link.

Enable Email and configure a production SMTP sender. Supabase's default email
service is restricted and is not sufficient for public pilot registration.
Email delivery and provider credentials are account settings, not repository
changes. The page only offers code entry when the person indicates their email
contains a code; changing templates to include Token makes that fallback useful.

For each SSO provider, enable it in Supabase and enter valid credentials from
that provider. The provider's authorized callback is the Supabase project's
`/auth/v1/callback` URL; Supabase then returns to the app callback allowed above.
X must return a verified email address. Public auth settings only prove a
provider is enabled, not that its external credentials or scopes are correct.

## Release verification

- Request a new email, open it in a different browser and confirm sign-in.
- Verify the email code if the template includes one; expired or reused tokens
  must fail without establishing a session.
- Check password sign-in with an account that has a confirmed email and password.
  An account created only with an email link may not have a password.
- Complete each enabled provider's real OAuth flow. Disabled buttons must remain
  hidden and direct requests for them must be rejected.
- Confirm a database/profile-loading failure offers retry and does not silently
  grant access or change an existing profile's verified identity or role.

`GET /api/auth/config` reports public method availability. It contains no secrets.
Successful verified email returns update the existing pilot sign-in receipt;
code compilation and local rehearsals do not count as proof of real inbox delivery.

For a local-only API rehearsal, run `node scripts/rehearsal/auth-repair-check.mjs`.
It starts a disposable provider and dev server with fake public credentials in
one process namespace. It sends no real emails and does not use a production DB.
