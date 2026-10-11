import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient as createSessionClient } from "@/lib/supabase/server";
import { hasSupabase } from "@/lib/env";
import { publicSupabaseConfig, authFetch } from "@/lib/supabase/config";

/**
 * The private bucket an applicant's documents live in, reached as the applicant.
 *
 * Everything here runs with the caller's own Supabase session, never with a
 * service-role key. That is a deliberate choice: the policies in
 * `supabase/migrations/004_onboarding_documents_storage.sql` are then the thing
 * actually enforcing "your own documents only" and "operators may read", rather
 * than decoration behind a key that bypasses them. `npm run verify:rls` proves
 * those policies against a real PostgreSQL, so the enforcement is tested; a
 * service-role path would have moved the enforcement into route code that no
 * policy check can see.
 *
 * It also means there is no new secret to hold. The anon key is already public
 * by design, and the session is the applicant's own.
 */

export const ONBOARDING_BUCKET = "onboarding-docs";

/** How long an operator's link to a document stays valid. */
export const SIGNED_URL_SECONDS = 120;

export class StorageError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "StorageError";
    this.status = status;
  }
}

 type CallerStorage = {
  /** A short-lived link to one object, or null when it is absent or not theirs. */
  signedReadUrl(path: string, seconds?: number): Promise<string | null>;
  /** Readable by this caller and present. Absence and refusal are the same answer. */
  exists(path: string): Promise<boolean>;
};

/**
 * Test seam, mirroring lib/supabase/verify.ts and lib/prisma.ts.
 *
 * Nothing in the application sets this. It exists so the routes above can be
 * driven in the isolated suite -- where there is no Supabase, no bucket and no
 * network -- without the routes learning a second code path for tests.
 */
const globalForStorage = globalThis as unknown as {
  nowwwOnboardingStorage?: (req: Request) => Promise<CallerStorage>;
};

/**
 * A client carrying the caller's identity.
 *
 * Exported because the operator-readiness probe needs the same client: the
 * question it answers -- can this operator read a document -- is a question
 * about this session, and asking it with any other credential would answer a
 * different one.
 *
 * A browser sends cookies, which the ssr client already reads. A native app
 * sends `Authorization: Bearer <access token>` and no cookies, so that header is
 * forwarded verbatim and Supabase resolves `auth.uid()` from it. Without the
 * second case every Expo build would be told its own documents do not exist.
 */
export async function supabaseForCaller(req: Request) {
  const config = publicSupabaseConfig();
  if (!config) throw new StorageError("Document upload is not configured on this deployment.", 503);

  const header = req.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) {
    return createSupabaseClient(config.url, config.key, {
      global: { headers: { Authorization: header }, fetch: authFetch },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return await createSessionClient();
}

export async function storageForCaller(req: Request): Promise<CallerStorage> {
  if (globalForStorage.nowwwOnboardingStorage) return globalForStorage.nowwwOnboardingStorage(req);
  if (!hasSupabase()) throw new StorageError("Document upload is not configured on this deployment.", 503);

  const client = await supabaseForCaller(req);
  const bucket = client.storage.from(ONBOARDING_BUCKET);

  return {
    async signedReadUrl(path: string, seconds = SIGNED_URL_SECONDS) {
      const { data, error } = await bucket.createSignedUrl(path, seconds);
      // A missing object and a policy refusal both arrive here as an error, and
      // telling them apart would tell a caller whether somebody else's document
      // exists. They stay the same answer.
      if (error || !data?.signedUrl) return null;
      return data.signedUrl;
    },
    async exists(path: string) {
      // Signing is the cheapest existence probe that the read policy governs:
      // it succeeds only for an object that is there and that this caller is
      // allowed to read. `list` would need a separate policy shape and would
      // return a directory the caller may not read an object from.
      const { data, error } = await bucket.createSignedUrl(path, 30);
      return Boolean(!error && data?.signedUrl);
    },
  };
}
