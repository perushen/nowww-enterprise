import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const STAGING_REF = 'zrjnxfwehbitqwzerwli';
const providerSecrets = /^(?:PAYSTACK_|STRIPE_|NEXT_PUBLIC_STRIPE_|TWILIO_|WHATSAPP_|EXPO_ACCESS_TOKEN$|RESEND_API_KEY$|NEXT_PUBLIC_VAPID_PUBLIC_KEY$|VAPID_PRIVATE_KEY$|NEXT_PUBLIC_WHATSAPP_NUMBER$|NOWWW_VOICE_NUMBER$|CRON_SECRET$|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_IMPERSONATE_SERVICE_ACCOUNT$|X402_|NOWWW_X402_)/;
const harmlessProviderVars = new Set(['WHATSAPP_PUBLIC_CHAT_PAUSED','PAYSTACK_LIVE_ENABLED','PAYSTACK_TRANSFERS_ENABLED','PAYSTACK_WEBHOOK_CONFIGURED']);
const flagNames = ['ENTERPRISE_DEMO','NOWWW_CASH_REHEARSAL','NOWWW_LIVE_TRANSPORT','PAYSTACK_LIVE_ENABLED','PAYSTACK_TRANSFERS_ENABLED','PAYSTACK_WEBHOOK_CONFIGURED','NOWWW_GITHUB_SCHEDULER_ENABLED','NOWWW_CONTROL_ROOM_ENABLED','NOWWW_REWARDS_ENABLED','NOWWW_ALLOW_EXTERNAL_AI','NOAH_PUBLIC_RESEARCH_ENABLED'];
const isSha = (v) => /^[0-9a-f]{40}$/.test(v ?? '');
const component = (s) => decodeURIComponent(s);
const active = (v) => Boolean(v?.trim());
function parsed(value) {
  if (!value || value !== value.trim() || /[\r\n\t\\]/.test(value)) return null;
  try { return new URL(value); } catch { return null; }
}

// Parses only allowlisted Supabase connection forms. Never return credentials
// in diagnostics. Disallow DB URL options that can override the dial target.
export function stagingDbTarget(value, limitedRole = 'nowww_rehearsal_readonly') {
  const u = parsed(value);
  if (!u || !['postgres:','postgresql:'].includes(u.protocol) ||
      !u.password || u.hash || u.pathname !== '/postgres' ||
      !['5432','6543'].includes(u.port) ||
      u.searchParams.getAll('sslmode').length !== 1 ||
      u.searchParams.get('sslmode') !== 'verify-full' ||
      [...u.searchParams.keys()].some(k => k !== 'sslmode')) return null;
  let user;
  let password;
  try { user = component(u.username); password = component(u.password); } catch { return null; }
  const direct = u.hostname === `db.${STAGING_REF}.supabase.co`;
  const shared = /^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(u.hostname);
  if (!['nowww_rehearsal_readonly','nowww_rehearsal_app'].includes(limitedRole)) return null;
  // Deliberately refuse postgres / owner credentials in the release probe.
  if (!(direct && user === limitedRole || shared && user === `${limitedRole}.${STAGING_REF}`)) return null;
  return {host:u.hostname,port:Number(u.port),user,password,database:'postgres'};
}

export function preflight(env, candidateSha, { requireProbe = true } = {}) {
  const checks = [];
  const check = (code, ok) => checks.push({code,ok:Boolean(ok)});
  check('vercel_preview_not_production', env.VERCEL === '1' && env.VERCEL_ENV === 'preview' && env.NODE_ENV === 'production');
  check('exact_candidate_sha', isSha(candidateSha) && candidateSha === env.VERCEL_GIT_COMMIT_SHA);
  const host = env.VERCEL_URL;
  const app = parsed(env.NEXT_PUBLIC_APP_URL);
  check('same_preview_origin', /^[a-z0-9][a-z0-9-]+\.vercel\.app$/.test(host ?? '') &&
    app?.href === `https://${host}/`);
  check('exact_staging_supabase_auth_origin', parsed(env.NEXT_PUBLIC_SUPABASE_URL)?.href === `https://${STAGING_REF}.supabase.co/`);
  // Format only: modern publishable keys are opaque. Real staging Auth
  // validation must still be exercised using synthetic signed-in accounts.
  const keys = [env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,env.NEXT_PUBLIC_SUPABASE_ANON_KEY].filter(active);
  check('publishable_key_only', keys.length > 0 && keys.every(k => /^sb_publishable_[A-Za-z0-9_-]+$/.test(k)));
  check('exact_staging_app_db_role_and_verified_tls', stagingDbTarget(env.DATABASE_URL, 'nowww_rehearsal_app'));
  if (requireProbe) check('separate_staging_readonly_probe_role', stagingDbTarget(env.NOWWW_STAGING_PROBE_DATABASE_URL));
  check('no_implicit_postgres_overrides', !Object.keys(env).some(k => /^PG[A-Z]/.test(k) && active(env[k])) && env.NODE_TLS_REJECT_UNAUTHORIZED !== '0');
  check('no_shadow_database', !active(env.SHADOW_DATABASE_URL));
  check('test_identity_bypass_and_live_switches_off', env.ADMIN_REQUIRE_AUTH === 'true' && flagNames.every(k => !active(env[k]) || env[k] === 'false'));
  check('whatsapp_paused_and_external_providers_unconfigured', env.WHATSAPP_PUBLIC_CHAT_PAUSED === 'true' &&
    !Object.keys(env).some(k => providerSecrets.test(k) && !harmlessProviderVars.has(k) && active(env[k])));
  return checks;
}

export async function checkLedger(client, expected) {
  // No application rows. No mutations. Explicit read-only transaction even
  // with the separately limited database role. Compare the entire lineage.
  let started = false;
  try {
    await client.query('BEGIN READ ONLY');
    started = true;
    await client.query("SET LOCAL statement_timeout = '4000ms'");
    const {rows} = await client.query('SELECT migration_name, checksum, finished_at, rolled_back_at FROM public._prisma_migrations ORDER BY migration_name LIMIT 100');
    const names = Object.keys(expected);
    return names.length === 43 && rows.length === names.length &&
      new Set(rows.map(r => r.migration_name)).size === names.length &&
      rows.every(r => Object.hasOwn(expected,r.migration_name) && expected[r.migration_name] === r.checksum && r.finished_at && !r.rolled_back_at);
  } finally {
    if (started) await client.query('ROLLBACK');
  }
}

async function main() {
  if (!/^[0-9a-f]{40}$/.test(process.argv[2] ?? '') || ![3,4].includes(process.argv.length) ||
      (process.argv.length === 4 && process.argv[3] !== '--read-ledger')) {
    console.error('Usage: node scripts/staging-preflight.mjs <expected-source-commit> [--read-ledger]');
    process.exitCode = 2;
    return;
  }
  const checks = preflight(process.env, process.argv[2]);
  if (checks.every(c => c.ok) && process.argv[3] === '--read-ledger') {
    let client;
    try {
      const pg = (await import('pg')).default;
      const expected = JSON.parse(await readFile(new URL('./staging-lineage.json',import.meta.url),'utf8'));
      client = new pg.Client({...stagingDbTarget(process.env.NOWWW_STAGING_PROBE_DATABASE_URL), ssl:{rejectUnauthorized:true},
        connectionTimeoutMillis:5000,query_timeout:6500});
      await client.connect();
      checks.push({code:'connected_readonly_migration_lineage_exact_43',ok:await checkLedger(client,expected)});
    } catch {
      checks.push({code:'connected_readonly_migration_lineage_exact_43',ok:false});
    } finally {
      if (client) await client.end().catch(() => {});
    }
  }
  const ok = checks.every(c => c.ok);
  console.log(JSON.stringify({ok,scope:'configuration and optional read-only database lineage; no deployment protection, sessions, or writes proven',checks}));
  process.exitCode = ok ? 0 : 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main().catch(() => { console.error('Staging preflight failed.'); process.exitCode = 1; });
