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

## Cloud bootstrap versus later device gates

On 14 October the cloud draft still reported `has_saved_binding=false` for
`EXPO_TOKEN`, `VERCEL_TOKEN` and `SUPABASE_ACCESS_TOKEN`; runtime management
access was unavailable. Masked editor screenshots and a successful draft save
do not establish active access. In the ChatGPT environment panel, open
**Network secrets → Manage**, bind the existing account tokens to
`api.expo.dev`, `api.vercel.com` and `api.supabase.com` respectively, then
review/save the environment and **Publish**. Use these token pages while signed
in; paste values only into secure settings, never chat:

- Expo: https://expo.dev/settings/access-tokens
- Vercel: https://vercel.com/account/tokens
- Supabase: https://supabase.com/dashboard/account/tokens

The supplied EAS UUID `153effdb-7222-468e-a3cb-2d5c18ab2bbc` is now retained in
`mobile/app.json`. SDK57 does not require a guessed Expo owner when that existing
UUID is linked. Derive owner and Vercel project/team IDs from authenticated
metadata. Preserve the existing Supabase project `aqqpyfntmpjvonyfaimy` and
Firebase project `no-c1a4a`; do not create replacement projects.

If review bundles not-yet-known ownership, production certificate or device
requirements with basic access, stage the bootstrap bindings separately. The
draft tool adds requirements but cannot remove them; remove unavailable
later-stage requirements in the review UI and retain them as readiness gates in
the completion record. Do not enter dummy values to enable publication.
Saving/publishing the draft still needs an actual read-only project check;
neither step proves signing, push, device acceptance or snapshot restoration.

The Expo query fields are drawn from the official `eas-cli` 24.12.1
`AppQuery`, `UserQuery` and `EnvironmentVariablesQuery`, with value/email fields
removed. Vercel's read endpoint is from official `@vercel/sdk` 1.28.43
`projectsGetProject`; Supabase's list endpoint is from the official CLI's
`apps/cli-go/pkg/api/client.gen.go` `V1ListAllProjects`.

Local repeat: `node scripts/provider-access-check.mjs`. Local missing bindings
do not establish GitHub Actions availability. Run the isolated regressions with
`node --import tsx --test tests/provider-access-check.mts`.
