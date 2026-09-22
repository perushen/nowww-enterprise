# nowww.co.za DNS — measured state, and why the nameserver change is a trap

Measured 2026-09-22 over DNS-over-HTTPS and HTTPS against the live domain.
Everything below is observed, not assumed.

## What is actually true right now

**The domain is already on Vercel and already serving this application.**

    nowww.co.za.       A     76.76.21.21      (Vercel's apex address)
    www.nowww.co.za.   A     76.76.21.21

    $ curl https://nowww.co.za/api/health
    {"ok":true,"service":"nowww-enterprise","db":"up",
     "integrations":{"database":true,"paystack":true,"supabase":true,...}}

    $ curl -X POST https://nowww.co.za/api/webhooks/paystack -d '{}'
    400          # the route exists and rejected an unsigned body. Not a 404.

**The zone is served by Cloudflare, not by the registrar.**

    nowww.co.za.   NS   yadiel.ns.cloudflare.com.
    nowww.co.za.   NS   heidi.ns.cloudflare.com.

So DNS records are edited in the **Cloudflare dashboard**, not in the
registrar's panel. The registrar only holds the delegation. That alone
explains a lot of confusion about which screen to use.

The A records return `76.76.21.21` rather than a Cloudflare address, which
means they are **DNS-only (grey cloud)**, not proxied. That is the correct
setting for Vercel and it is already right. Turning the orange cloud on would
break certificate issuance and, with Cloudflare SSL on Flexible, produce a
redirect loop.

**Zoho Mail is live on this domain.**

    nowww.co.za.   MX    10 mx.zoho.com.
                         20 mx2.zoho.com.
                         50 mx3.zoho.com.
    nowww.co.za.   TXT   v=spf1 include:zohomail.com ~all
    nowww.co.za.   TXT   zoho-verification=zb21367613.zmverify.zoho.com

## Therefore: do not change the nameservers

Vercel's email is a standing nudge sent to every domain not using its
nameservers. It is not an error report, and nothing is broken. Acting on it
would:

- **take email down.** Delegation moves the entire zone. The three Zoho MX
  records, the SPF record and the Zoho verification TXT are held at
  Cloudflare. The moment `nowww.co.za` delegates to `ns1/ns2.vercel-dns.com`,
  none of them resolve. Mail to the domain bounces or silently fails, and the
  Zoho verification lapsing can cost the mailbox configuration too.
- **gain nothing.** The apex and `www` already resolve to Vercel, HTTPS
  already serves, and the certificate is already valid. There is no capability
  on the other side of that switch that this domain does not have today.
- **take up to 48 hours to reverse**, unlike a record change.

The "invalid" the registrar reported was correct and was doing you a favour:
`ns1.vercel-dns.com` is a nameserver hostname, and it was almost certainly
being entered into a field that wanted a record type, a name and a value.

**If the nameservers are moved anyway**, every record in the Cloudflare zone —
the three MX records, both TXT records, and the two A records above — must be
recreated in Vercel's DNS *before* the delegation changes, and mail verified
afterwards with `dig nowww.co.za MX +short`. This is a deliberate migration
with an outage window, not a checkbox.

## The real remaining blocker

From the health endpoint just now:

    "paystackWebhookProven": false,
    "paystackWebhookLastAt": null,
    "readinessStatus": "BLOCKED"

No signed Paystack webhook has ever reached this deployment. DNS is not what
is holding the platform back — this is. Set the webhook URL in the Paystack
dashboard to:

    https://nowww.co.za/api/webhooks/paystack

That URL resolves and answers today, as measured above. Until a signed
webhook arrives, a paid order or a completed transfer may never be confirmed.

Also visible and separately outstanding: `"otpChannels": []` — no OTP channel
is configured, so the WhatsApp delivery path has nothing to send through yet.
That is waiting on Meta Business verification.

## Checking, any time

    curl -s -H 'accept: application/dns-json' \
      'https://dns.google/resolve?name=nowww.co.za&type=MX'
    curl -s https://nowww.co.za/api/health | head -c 300
