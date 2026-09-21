# Customer login: the magic link that arrives and then fails

Reported 2026-09-21: the link arrives, the customer taps it, and they land back
on sign-in with an error.

## What is actually happening

`signInWithOtp` uses **PKCE**. When the customer asks for a link, the Supabase
client writes a *code verifier* into the storage of **the browser that asked**.
The link comes back carrying a `code`, and the verifier is what proves the code
belongs to this session.

On a phone the link is almost never opened in that browser. Someone requests it
in Safari or Chrome, then taps it inside Gmail or Outlook, which opens its own
in-app webview with its own storage. The verifier is not there, Supabase
returns `flow_state_not_found` or `bad_code_verifier`, and the callback sends
them back to sign-in.

The code already tells these apart: `lib/auth/callback.ts` maps them to
`error=browser`, and the page says *"Open the newest sign-in link in the same
browser where you requested it."* That message is correct and it is also asking
the customer to work around a flow that should not need working around.

**This is not a code fault.** Nothing in this repository can supply a verifier
the browser never stored.

## The fix: move the email templates to the token_hash flow

`token_hash` is verified entirely server-side. There is no browser state, so it
works wherever the link is opened. `authCallbackDestination` already handles it
— `verifyOtp` with `type` of `magiclink`, `signup` or `email` — and all three
are covered by tests.

In the Supabase dashboard: **Authentication → Email Templates**.

Because `shouldCreateUser: true` is set on `signInWithOtp`, **two** templates
send sign-in links, and both must change. Changing only one leaves exactly half
the customers broken — existing accounts or new ones, depending which you miss.

**Magic Link** (an account that already exists) — replace the link with:

```
{{ .SiteURL }}/api/auth/callback?token_hash={{ .TokenHash }}&type=magiclink&next=/
```

**Confirm signup** (a first-time email) — replace the link with:

```
{{ .SiteURL }}/api/auth/callback?token_hash={{ .TokenHash }}&type=signup&next=/
```

Leave the rest of each template alone. Do not keep `{{ .ConfirmationURL }}`
alongside it: a link carrying both `code` and `token_hash` is refused on
purpose, since accepting whichever happened to verify would make the stricter
check meaningless.

### While you are in there

**Authentication → URL Configuration.**

- *Site URL* must be `https://nowww.co.za`. `{{ .SiteURL }}` in the templates
  above resolves to it, so a wrong value sends every link to the wrong host.
- *Redirect URLs* must include `https://nowww.co.za/api/auth/callback`. The
  PKCE path still uses it, as does OAuth.

## Confirming it worked

Request a link, then **deliberately open it in a different browser** from the
one you asked in — that is the case that fails today and must now succeed.

If it still fails, the error in the URL says which fault it is:

| `?error=` | meaning |
| --- | --- |
| `browser` | still on the PKCE path — a template was missed, or the old email is still in the inbox |
| `expired` | the link is over an hour old or was already used |
| `auth` | anything else, most often a Site URL or Redirect URL mismatch |

## Not this

Two things that look like this fault and are not:

- **No email at all** is a different problem: Supabase's built-in mailer is
  rate-limited and unreliable for real inboxes. That needs custom SMTP, and
  `authMessage` already reports the send-rate and SMTP failures distinctly.
- **Password sign-in rejected** on an account created by magic link is correct:
  it has no password. `email_not_confirmed` and `invalid_credentials` are
  reported separately for this reason.
