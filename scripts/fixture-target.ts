/**
 * Where a fixture-writing script is allowed to point.
 *
 * `ALLOW_MOCK_DATA=true` says the operator meant to create fabricated actors and
 * transactions. It says nothing about *where*, and these scripts defaulted to
 * the production alias — so the one flag that felt like a safety check was also
 * the flag that armed the thing it was protecting against.
 *
 * The destination is now guarded separately from the intent, and fails closed.
 */

/** Hosts that must never receive fabricated orders, whatever the flags say. */
const FORBIDDEN = ["nowww-enterprise.vercel.app", "nowww.co.za"];

function isLocal(hostname: string) {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "0.0.0.0" ||
    hostname === "[::1]" ||
    hostname.endsWith(".local")
  );
}

/**
 * Resolve and vet the base URL.
 *
 * Local is allowed. Anywhere else needs `E2E_ALLOW_REMOTE=true`, which is a
 * deliberate act by someone who knows they are pointing a data-writing script at
 * a shared environment. Production is refused outright: there is no correct
 * reason to fabricate orders there.
 */
export function fixtureBaseUrl(explicit?: string) {
  const raw = (explicit || process.env.SMOKE_BASE_URL || "http://localhost:3000").replace(/\/$/, "");

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`SMOKE_BASE_URL is not a valid URL: ${raw}`);
  }

  const host = url.hostname.toLowerCase();

  if (FORBIDDEN.some((blocked) => host === blocked || host.endsWith(`.${blocked}`))) {
    throw new Error(
      `Refusing to run a fixture-writing script against ${host}. ` +
        "This script creates fabricated accounts and orders, which must never touch production.",
    );
  }

  if (!isLocal(host) && process.env.E2E_ALLOW_REMOTE !== "true") {
    throw new Error(
      `Refusing to write fixtures to ${host}. ` +
        "Point SMOKE_BASE_URL at a local server, or set E2E_ALLOW_REMOTE=true if this really is an isolated test environment.",
    );
  }

  return raw;
}

/**
 * The same question for the database a fixture script writes to.
 *
 * Seeding the database the pilot runs on is the other half of this footgun.
 */
export function assertFixtureDatabase(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) return;
  let host = "";
  try {
    host = new URL(connectionString).hostname.toLowerCase();
  } catch {
    return;
  }
  if (isLocal(host) || process.env.E2E_ALLOW_REMOTE === "true") return;
  throw new Error(
    `Refusing to write fixtures to the database at ${host}. ` +
      "Use a disposable database, or set E2E_ALLOW_REMOTE=true if this really is an isolated test environment.",
  );
}
