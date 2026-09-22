# nowww.co.za DNS — why the registrar says "invalid"

Written because Vercel asked for records and the registrar refused them. The
registrar is almost certainly right to refuse, and the fix is to ask it for a
different record rather than the same one again.

## The one that bites everybody

**A CNAME cannot exist at the apex.** The apex is the bare domain,
`nowww.co.za`, with nothing in front of it. It already holds SOA and NS
records, and a CNAME is only legal on a name that holds nothing else
(RFC 1912 §2.4). So a panel that refuses `CNAME @ -> cname.vercel-dns.com`
is enforcing the spec, not misbehaving.

What to enter instead, at the apex:

| Registrar offers | Enter |
| --- | --- |
| `ALIAS`, `ANAME`, or "CNAME flattening" | that, pointing at the hostname Vercel gave |
| only A / AAAA / CNAME / MX / TXT | an **A** record with the IPv4 address from Vercel's own panel |

Do not type an IP address from memory or from a blog post, this file
included. Vercel has used more than one apex IP and serves the current one in
the project's Domains page next to the record it is asking for. An A record
pointing at an address Vercel has retired resolves and then fails to answer,
which looks like a broken site rather than a wrong record.

`www.nowww.co.za` is a subdomain, not the apex, so a CNAME there is legal and
is what Vercel wants.

## The second one

**The name field wants the label, not the whole hostname.** Most South
African panels (Xneelo, Afrihost, Domains.co.za) append the zone for you, so:

- for the apex, enter `@` — or leave the field empty if the panel says to
- for `www.nowww.co.za`, enter `www`
- for a verification record on `_vercel.nowww.co.za`, enter `_vercel`

Typing `www.nowww.co.za` into a field that appends the zone creates
`www.nowww.co.za.nowww.co.za`. Some panels notice and reject it; the ones that
do not are worse, because the record exists and never matches.

## The third one

**TXT values.** Vercel shows the value with quotes around it in some views.
If the panel adds its own quoting, entering them yields `""abc123""` and
verification never passes. Enter the bare value. If the panel offers a
"trailing dot" or FQDN toggle for CNAME targets, `cname.vercel-dns.com.`
with the dot means "exactly this"; without it some panels append the zone
again.

## Order of operations

1. In Vercel, open the project → Settings → Domains. Read the record it is
   asking for: type, name, value.
2. Match it against the table above. If it is a CNAME at the apex, ignore it
   and take the A/ALIAS route.
3. Enter it at the registrar. Save.
4. Propagation is real but usually minutes, not days, on a fresh `.co.za`
   record. `dig nowww.co.za A +short` and `dig www.nowww.co.za CNAME +short`
   answer whether the record exists yet; the Vercel panel answers whether
   Vercel can see it.

## What this unblocks

`NEXT_PUBLIC_APP_URL` and the Paystack webhook URL
(`https://nowww.co.za/api/webhooks/paystack`) both name this domain. Until it
resolves to the deployment, the webhook has nowhere to arrive, and a payment
that succeeds at Paystack is never recorded here. That is the live
consequence, and it is the reason this is worth finishing before anything
cosmetic.

## What I cannot do from here

I cannot see the registrar's panel or Vercel's Domains page, and I will not
guess at the exact values — a wrong A record is indistinguishable from an
outage. Send the exact type, name and value Vercel is asking for, plus the
registrar's error text, and the remaining ambiguity disappears.
