# Read-only provider binding diagnostics

Run **Actions → Read-only provider access check** on the reviewed branch. The
job uses the repository's `production` environment and selected named secrets
and variables. A 403 reading GitHub secret metadata from a local session does
not establish that the Actions job has no credentials. This job checks their
actual availability in its own environment without exporting them.

The log contains presence booleans, safe HTTP/GraphQL failure classifications,
matching existing project identifiers, and selected EAS variable names with
type/visibility/environment metadata. It never prints tokens, provider account
emails, environment values, Firebase file contents, API error bodies or
unfiltered project responses. It creates no artifact, secret export or provider
mutation. A completed workflow means diagnostics ran, not launch/build approval.

- Expo uses `EXPO_TOKEN`, falling back to `EAS_TOKEN`. With `EAS_PROJECT_ID`, it
  reads that existing app and checks slug `nowww`. Without it, it reads the
  authenticated actor's account names in memory and looks up existing
  `@account/nowww` apps (at most 20 accounts). `EXPO_OWNER` restricts discovery.
  Multiple matches need the correct project selected; no project is created.
  Project and account environment metadata are inspected without values or
  file contents. Names alone cannot prove those values or Android push work.
- Vercel uses `VERCEL_TOKEN` and optional `VERCEL_ORG_ID` to read
  `VERCEL_PROJECT_ID`, or the already documented `nowww-enterprise` project
  name. It reports whether that expected name matches and changes no setting.
- Supabase uses `SUPABASE_ACCESS_TOKEN` to list accessible projects. It selects
  `SUPABASE_PROJECT_REF` when supplied, otherwise returns refs for existing
  project names containing `nowww`. No credentials, database connection values,
  policies or migrations are fetched or applied.

Selected bindings: `EXPO_TOKEN`, `EAS_TOKEN`, `EAS_PROJECT_ID`, `EXPO_OWNER`,
`GOOGLE_SERVICES_JSON`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`,
`SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`. IDs/owner may be repository or
environment variables; sensitive credentials remain secrets. Provider-scoped
credentials must already be supplied through authorized environment settings.
`BINDING_MISSING` means unavailable to this job, not absent from every service
or secret store. `BOUND_CHECK_FAILED` requires scope/network/auth investigation.

The actual production-environment diagnostic
[38360695315](https://github.com/perushen/nowww-enterprise/actions/runs/38360695315)
completed successfully on merged PR #44. **All eleven selected bindings were
false**; Expo, Vercel and Supabase each reported `BINDING_MISSING`. No account was
created and no credential was exported. The deployment's public Supabase client
configuration is available independently; that does not grant provider management,
Expo/Firebase or production signing access. Supply existing account/project
bindings securely, then rerun this read-only diagnostic to verify actual scopes.

The Expo query fields are drawn from the official `eas-cli` 24.12.1
`AppQuery`, `UserQuery` and `EnvironmentVariablesQuery`, with value/email fields
removed. Vercel's read endpoint is from official `@vercel/sdk` 1.28.43
`projectsGetProject`; Supabase's list endpoint is from the official CLI's
`apps/cli-go/pkg/api/client.gen.go` `V1ListAllProjects`.

Local repeat: `node scripts/provider-access-check.mjs`. Local missing bindings
do not establish GitHub Actions availability. Run the isolated regressions with
`node --import tsx --test tests/provider-access-check.mts`.
