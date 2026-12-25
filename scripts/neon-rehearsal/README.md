# FreshStop database rehearsal

Use a private test shell at the repository root. This runs the existing
Next handlers in-process using Prisma over secure Neon WebSockets.
There is no deployed UI. All four identities, the delivery, checkout,
merchant and ledger are synthetic. Public ordering stays disabled.

Only the empty rehearsal database on Neon project `flat-mouse-10526735`,
branch `br-snowy-rice-aqkkebpb`, is accepted. Use the direct, unpooled
`rehearsal_owner` URL for `freshstop_rehearsal` with sslmode=require.
Do not put the URL in Git, logs or a web deployment.

Install the two sets of dependencies, then read the direct URL privately.
Use Bash with tracing disabled.

```bash
npm ci
npm --prefix scripts/neon-rehearsal ci --ignore-scripts
read -rsp 'Direct rehearsal URL: ' url
printf '%s\n' "$url" | bash scripts/neon-rehearsal/run.sh --verify
unset url
```

The default verification above only reads the existing result. Before the
first run on the empty target, use the same pipeline with `--prepare`, then
`--rehearse` once. Preparation replays the checked-out migration SQL in order
without writing Prisma deployment history. Keep this isolated database out
of any deployment workflow. The handler suite refuses a second run against
existing orders. It includes a cancellation fixture and one completed demo
delivery. For repeatable fresh runs use `bash scripts/freshstop-local.sh`
with PostgreSQL tools on PATH instead.

A demo settlement produces one expected unbacked payment in Ops. Neither
provider settlement nor scheduled worker execution follows from this test.
