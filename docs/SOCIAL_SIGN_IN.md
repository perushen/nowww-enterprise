# Google, Apple and X sign-in

Three buttons on `/auth/sign-in`. The code side is done; each provider needs
credentials that only its own developer console can issue.

**X did not exist before 2026-09-21.** The handler was typed
`"google" | "apple"` and the page hardcoded two buttons, so there was nothing
to switch on. All three now render from `OAUTH_PROVIDERS` in
`lib/auth/oauth.ts`, so a fourth is one entry and cannot be half-added.

## The one URL all three need

Every provider must be told where to send the customer back. That address is
Supabase's, never this application's:

```
https://aqqpyfntmpjvonyfaimy.supabase.co/auth/v1/callback
```

Supabase verifies the provider's response and then redirects to
`/api/auth/callback` on nowww.co.za. Registering this app's URL at the provider
instead is the usual first mistake, and it fails in a way that looks like bad
credentials.

## Google

1. Google Cloud Console → **APIs & Services → Credentials → Create OAuth client
   ID → Web application**.
2. **Authorized redirect URIs**: the Supabase callback above.
3. **Authorized JavaScript origins**: `https://nowww.co.za`.
4. Configure the **OAuth consent screen**. While it is in Testing, only the
   accounts listed there can sign in — everyone else gets an error that reads
   like a misconfiguration. Publish it before launch.
5. Supabase → Authentication → Providers → Google: paste the client ID and
   secret, enable.

## Apple

The fiddliest of the three, and it needs a paid Apple Developer account.

1. Create a **Services ID**, not an App ID. The Services ID is the client id.
2. Enable **Sign In with Apple** on it, and register:
   - **Domain**: `nowww.co.za`
   - **Return URL**: the Supabase callback above
3. Create a **Sign in with Apple key** and download the `.p8`. It is offered
   once and cannot be downloaded again.
4. Supabase → Providers → Apple: Services ID, Team ID, Key ID, and the `.p8`
   contents. Supabase mints the client secret from them; Apple's secret is a
   JWT with a maximum lifetime of six months, so this is not permanent — put a
   reminder somewhere before it expires and signs everybody out.
5. Apple requires domain verification. It will hand you a file to host; serve
   it from `public/` so it survives a deploy.

## X

Supabase's provider name is **`twitter`**, not `x`. That is deliberate in the
code and must not be "corrected": sending `x` fails with an error that reads as
though the provider were disabled, sending you to switch on something already
on.

1. X Developer Portal → your project → **User authentication settings**.
2. Type: **Web App**. **Callback URI**: the Supabase callback above. Website
   URL: `https://nowww.co.za`.
3. Request **email address from users** in those settings. This is the part
   that matters, and see below for why.
4. Supabase → Providers → Twitter: API key and secret, enable.

### X will still fail without an email, and that is correct

`authCallbackDestination` refuses a session whose user has no verified email.
That check is what stops an unverified address being used to land on an
existing account, and it is not being relaxed for a provider's convenience.

X does not return an email by default, and plenty of X accounts have no
verified address at all. So even correctly configured, X sign-in fails for
those customers. It now fails as `?error=email` with its own message rather
than a generic failure, so it is not mistaken for bad credentials.

If that trade is not acceptable, the honest options are to drop the X button
rather than ship one that fails for a subset of people, or to decide
deliberately that an account may exist without a verified email — which is an
authentication boundary change and wants more thought than a dashboard toggle.

## Telling failures apart

| what the customer sees | cause |
| --- | --- |
| "Google sign-in is not available yet" | provider not enabled in Supabase |
| "Your browser blocked the … window" | pop-up blocker |
| "…did not share a verified email address" | `?error=email` — the X case above |
| back on sign-in, "couldn't verify this sign-in link" | `?error=auth`, usually the redirect URL registered at the provider |

Before this, all of the first three were one sentence: *"This sign-in provider
is unavailable. Please use email sign-in."* True of every cause and useful for
none, and it read as though sign-in itself were down when another provider
would have worked.
