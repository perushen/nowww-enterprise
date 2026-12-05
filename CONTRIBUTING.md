# Contributing to nowww

Keep changes small enough to understand and test. For a fix, explain the behavior that changed, why it matters, and what you ran. For a larger change, agree the scope with a maintainer before writing a substantial patch.

## Local workflow

1. Use the Node version in [`.nvmrc`](.nvmrc). Install from the committed lockfiles with `npm ci` and `npm --prefix mobile ci`.
2. Use local databases and synthetic identities. Do not point a test at production or add live provider credentials.
3. Add a regression test near the affected surface. Run `npm test` and the relevant typecheck; for larger changes, run `npm run ci`.
4. In the pull request, name the environment and tests you actually ran. Distinguish a browser fixture, a device run and a hosted smoke test. Record untested paths plainly.

## Review boundaries

- Keep applied migrations append-only. Use `prisma migrate deploy` in a disposable environment for migration verification.
- Preserve explicit customer approval and server-side authorization for bookings, payments and role changes. Test retry and recovery when the change can write state.
- Never attach real addresses, credentials, customer records, access tokens, provider payloads or identifying screenshots to an issue, pull request or Actions artifact.
- Use [SECURITY.md](SECURITY.md) for security reports rather than opening a public issue.
- A review or passing check is not authorization to deploy, publish an app, enable services or process payments.
