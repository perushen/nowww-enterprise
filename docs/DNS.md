# nowww.co.za DNS — why the registrar says "invalid"

Vercel's email asks for **nameservers**, not DNS records:

    ns1.vercel-dns.com
    ns2.vercel-dns.com

That is a delegation change, and it does not go in the zone editor. A
nameserver hostname typed into a field that wants a record type, a name and a
value is rejected as invalid every time, correctly. This is the most likely
cause of what you saw.

There are two ways to finish this. They are alternatives, not steps.

---

## Route A — hand the whole zone to Vercel (what the email asks for)

**Where it goes.** Not "DNS management" / "zone editor" / "manage records".
Look for **Nameservers**, **Delegation**, or **Name Server Update** — usually
on the domain's own page rather than under DNS. It is a list of hostnames with
no type and no value.

**Three things that make a .co.za registrar refuse it anyway:**

1. **ZACR checks before it accepts.** The `.co.za` registry queries the
   nameservers you name and rejects the change if they do not already answer
   authoritatively for `nowww.co.za`. So add the domain in Vercel **first** —
   the email says it is already set up there, which means `ns1`/`ns2` should
   answer and the check should pass. If it still refuses, that check is what
   is failing, and the registrar's error text will usually say so.
2. **A panel demanding an IP address for each nameserver.** Leave it blank.
   `vercel-dns.com` is a different zone from `nowww.co.za`, so glue records
   are neither needed nor permitted. If the field is mandatory, the panel is
   in the wrong mode — there is normally a "use external nameservers" or
   "hostname only" option.
3. **A trailing dot.** Some panels want `ns1.vercel-dns.com.`, some reject the
   dot. Try the other one before assuming the hostname is wrong.

**What it costs.** Delegation moves the *entire* zone, not just the website.
Anything currently served from the existing DNS provider — **MX records and
email above all**, plus any subdomain, SPF/DKIM TXT records, or a CNAME for a
third-party service — stops resolving at cutover unless it has been recreated
in Vercel's DNS **before** you switch. Nothing in this repository configures
mail, so I cannot tell from here whether `nowww.co.za` carries email. Open the
current zone and read it before switching. If it holds anything but the
website, copy those records into Vercel's DNS first.

Propagation is genuinely up to 48 hours for a nameserver change, unlike a
record change.

---

## Route B — keep the current DNS provider (the email's "Alternative setup")

This changes nothing about email and stays inside the panel you already have.
Vercel's Domains page shows the exact records. Two rules cover almost every
rejection:

**A CNAME cannot exist at the apex.** The apex is `nowww.co.za` with nothing
in front of it. It already holds SOA and NS records, and a CNAME is only legal
on a name holding nothing else (RFC 1912 §2.4). A panel refusing
`CNAME @ → cname.vercel-dns.com` is enforcing the spec.

| Registrar offers | Enter at the apex |
| --- | --- |
| `ALIAS`, `ANAME`, or CNAME flattening | that, pointing at the hostname Vercel gave |
| only A / AAAA / CNAME / MX / TXT | an **A** record with the IPv4 address from Vercel's Domains page |

Take that address from Vercel's own panel, not from memory and not from this
file. Vercel has used more than one apex address; an A record pointing at a
retired one resolves and then fails to answer, which reads as an outage rather
than a wrong record.

`www.nowww.co.za` is a subdomain, so a CNAME there is legal and is what Vercel
wants.

**The name field wants the label, not the hostname.** Most South African
panels append the zone for you, so enter `@` (or empty) for the apex, `www`
for `www`, `_vercel` for a verification record. Typing `www.nowww.co.za` into
a field that appends the zone creates `www.nowww.co.za.nowww.co.za` — some
panels catch it, and the ones that do not are worse, because the record exists
and never matches.

And if a TXT value is involved: enter it bare. Vercel displays it with quotes,
and a panel that adds its own quoting turns that into `""abc123""`, which
never verifies.

---

## Which one

**Route B, unless the zone holds nothing but the website.** It is reversible,
it cannot take email down, and it unblocks the deployment today rather than in
up to 48 hours. Route A is tidier afterwards and gives automatic certificate
renewal with no records to maintain — worth doing later, deliberately, once
the zone's contents have been copied across.

## Why this matters more than it looks

`NEXT_PUBLIC_APP_URL` and the Paystack webhook URL
(`https://nowww.co.za/api/webhooks/paystack`) both name this domain. Until it
resolves to the deployment the webhook has nowhere to arrive, and a payment
that succeeds at Paystack is never recorded here. That is the live
consequence.

## Checking

    dig nowww.co.za NS +short        # has the delegation moved (Route A)
    dig nowww.co.za A +short         # does the apex answer (Route B)
    dig www.nowww.co.za CNAME +short
    dig nowww.co.za MX +short        # run this BEFORE Route A, and after

`dig` answers whether the record exists. Vercel's Domains page answers whether
Vercel can see it. Both have to agree.

## What I cannot do from here

I cannot see the registrar's panel, Vercel's Domains page, or the current
zone, and I will not guess at exact values — a wrong A record is
indistinguishable from an outage, and a nameserver switch over live MX records
takes down mail. Send the registrar's error text and a list of the records
currently in the zone, and the remaining ambiguity disappears.
