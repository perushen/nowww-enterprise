## Evidence required for go-live

- [ ] Build, typecheck, lint and regression suites pass on the candidate commit.
- [ ] Clean-database migration and safe upgrade tested; production configuration verified.
- [ ] Verified auth, role enforcement and cross-tenant denial tests pass.
- [ ] Approved merchant catalogue and approved General onboarding work.
- [ ] Server-priced cart, checkout and provider settlement pass duplicate and failure tests.
- [ ] Merchant acceptance, assignment, pickup, delivery, tracking and reconciliation complete together.
- [ ] Refund, support, audit and notification failure paths work.
- [ ] Restricted categories and pilot geography enforced server-side.
- [ ] Monitoring and backup restore verified; privacy and terms reviewed.
- [ ] Physical dry run completed with customer, merchant, General and operator.
- [ ] Open P0 = 0 and open P1 = 0.

No box is checked solely because a page renders or a key exists.

## Post-audit implementation status
The baseline findings above describe the inherited code. See PRODUCTION_READINESS.md for the applied local fixes, final build/type/lint/test evidence, and remaining launch blockers. No production deployment was performed.

