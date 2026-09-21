import { hasSupabase } from "@/lib/env";
import { supabaseForCaller } from "@/lib/storage/onboarding-bucket";

/**
 * Whether an operator can actually open an applicant's documents.
 *
 * This platform decides who is an operator from ADMIN_EMAILS. The bucket decides
 * from `public.profiles.role`, because `onboarding_docs_read_operator` calls
 * `public.is_admin()` and that is what it reads. The two are separate systems and
 * nothing keeps them in step, so a person the platform lets into the approvals
 * queue can be refused every document in it.
 *
 * That failure looks exactly like an empty queue, which is the worst way for it
 * to appear: at the moment somebody needs to check a driver's licence, the
 * screen shows nothing and there is no reason to suspect a role mismatch. So it
 * is asked ahead of time, and the answer names the one statement that fixes it.
 *
 * Reading the operator's own profile row needs no special permission: the
 * `profiles_select_own` policy from 002 already allows it. If that read is
 * refused as well, something larger is wrong and this says so rather than
 * guessing.
 */

/**
 * The one question this asks of the auth database.
 *
 * A refusal and an unreachable database are different problems with different
 * remedies, so they are different answers rather than one null.
 */
export type ProfileAnswer =
  | { ok: true; role: string | null }
  | { ok: false; kind: "refused" | "unreachable" };

/**
 * Test seam, mirroring lib/supabase/verify.ts and lib/storage/onboarding-bucket.
 * Nothing in the application sets it. It exists because the real read goes
 * through the ssr client, which needs Next's request scope, and this check is
 * exactly the kind of branching logic that has to be provable without one.
 */
const globalForOperator = globalThis as unknown as {
  nowwwOperatorProfile?: (req: Request) => Promise<ProfileAnswer>;
};

async function readProfileRole(req: Request): Promise<ProfileAnswer> {
  if (globalForOperator.nowwwOperatorProfile) return globalForOperator.nowwwOperatorProfile(req);
  try {
    const client = await supabaseForCaller(req);
    // `profiles_select_own` already allows this; no extra permission is needed.
    // The policy narrows it to the caller's own row, so there is no filter here
    // and nothing else can come back.
    const { data, error } = await client
      .from("profiles")
      .select("role")
      .limit(1)
      .maybeSingle<{ role: string | null }>();
    if (error) return { ok: false, kind: "refused" };
    return { ok: true, role: data?.role ?? null };
  } catch {
    return { ok: false, kind: "unreachable" };
  }
}

export type OperatorReadiness = {
  ready: boolean;
  /** The role the auth database holds for this operator, when it could be read. */
  profileRole: string | null;
  reason: string | null;
  /** The exact statement that fixes it, or null when nothing is wrong. */
  sql: string | null;
};

const WANTED = "ADMIN";

export async function operatorReadiness(req: Request, email?: string | null): Promise<OperatorReadiness> {
  if (!hasSupabase()) {
    return {
      ready: false,
      profileRole: null,
      // Demo mode. Documents live in Supabase Storage, so there are none to read
      // and saying "ready" would be a lie in the reassuring direction.
      reason: "This deployment has no auth service configured, so there is no document storage to read.",
      sql: null,
    };
  }

  const answer = await readProfileRole(req);
  if (!answer.ok) {
    return {
      ready: false,
      profileRole: null,
      reason:
        answer.kind === "refused"
          ? "The auth database would not return this operator's own profile row. Apply supabase/APPLY_IN_DASHBOARD.sql, then sign in again."
          : "The auth database could not be reached to check this operator's role.",
      sql: null,
    };
  }
  const role = answer.role;

  if (role === WANTED) return { ready: true, profileRole: role, reason: null, sql: null };

  if (!role) {
    return {
      ready: false,
      profileRole: null,
      reason:
        "This operator has no row in public.profiles, so the bucket's operator policy cannot match them. Signing in once creates the row.",
      sql: null,
    };
  }

  return {
    ready: false,
    profileRole: role,
    reason: `The auth database has this operator as ${role}, and the bucket's operator policy needs ${WANTED}. Documents will not open until it agrees.`,
    // The email is the operator's own and is shown only back to them. It is
    // never logged: lib/observability does not carry it, and this string is
    // returned rather than recorded.
    sql: email
      ? `update public.profiles set role = '${WANTED}' where email = '${email.replace(/'/g, "''")}';`
      : `update public.profiles set role = '${WANTED}' where email = '<this operator's email>';`,
  };
}
