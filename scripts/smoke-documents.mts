/**
 * Prove document upload works against the real thing.
 *
 * This is the one path in onboarding that has never run against real
 * infrastructure. `npm run verify:rls` proves the bucket's policies against a
 * real PostgreSQL with a stub of Supabase Storage, and
 * `npm run verify:onboarding` proves the domain composes with the storage seam
 * standing in for the bucket. Neither has ever asked Supabase Storage itself to
 * accept a file, enforce a policy, or sign a URL.
 *
 * WHY THIS DOES NOT USE scripts/fixture-target.
 *
 * That guard refuses nowww.co.za outright, and it is right to: it protects
 * scripts that fabricate accounts, drivers and orders, and none of those belong
 * in production. This script fabricates nothing. It signs in as an account YOU
 * nominate and already own, uploads one small file to that account's own folder,
 * and reads it back. So it carries its own gate rather than weakening that one.
 *
 * WHAT IT WRITES. One document, to one account. Use a dedicated applicant
 * account created for this purpose -- the platform has no route for deleting an
 * OnboardingDocument row, deliberately, because an uploaded document is evidence.
 * The object itself is removed at the end when operator credentials are given.
 *
 * WHAT IT NEVER SEES. No credential is read from anywhere but your own shell,
 * and none is printed. The applicant's password is used once, for sign-in.
 *
 *   SMOKE_BASE_URL=https://nowww.co.za \
 *   NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_ANON_KEY=... \
 *   SMOKE_APPLICANT_EMAIL=... SMOKE_APPLICANT_PASSWORD=... \
 *   SMOKE_OPERATOR_EMAIL=... SMOKE_OPERATOR_PASSWORD=... \
 *   SMOKE_DOCUMENTS_CONFIRM="upload a document to this account" \
 *   npx tsx scripts/smoke-documents.mts
 */

import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const CONFIRM = "upload a document to this account";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Refusing to run: ${name} is not set.`);
    process.exit(1);
  }
  return value;
}

if (process.env.SMOKE_DOCUMENTS_CONFIRM !== CONFIRM) {
  console.error(
    `Refusing to run. This writes one real document to a real account.\n` +
      `Set SMOKE_DOCUMENTS_CONFIRM="${CONFIRM}" when you mean it.`,
  );
  process.exit(1);
}

const base = required("SMOKE_BASE_URL").replace(/\/$/, "");
const supabaseUrl = required("NEXT_PUBLIC_SUPABASE_URL");
const anonKey = required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
const applicantEmail = required("SMOKE_APPLICANT_EMAIL");
const applicantPassword = required("SMOKE_APPLICANT_PASSWORD");
const operatorEmail = process.env.SMOKE_OPERATOR_EMAIL?.trim();
const operatorPassword = process.env.SMOKE_OPERATOR_PASSWORD?.trim();

let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

/** The smallest real PNG. A document has to be a document. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

async function signIn(label: string, email: string, password: string) {
  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    // The provider's message can name the address; the address is the operator's
    // own, and the password is never in it. Printed so a wrong credential is
    // diagnosable without guessing.
    throw new Error(`${label} could not sign in: ${error?.message ?? "no session"}`);
  }
  return { client, token: data.session.access_token, userId: data.user!.id };
}

const api = async (token: string, path: string, init?: RequestInit) => {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text.slice(0, 200) }; }
  return { status: res.status, body };
};

let uploadedPath = "";
let applicant: { client: SupabaseClient; token: string; userId: string } | null = null;
let operator: { client: SupabaseClient; token: string; userId: string } | null = null;

try {
  console.log(`\nDocument upload against ${base}\n`);

  applicant = await signIn("applicant", applicantEmail, applicantPassword);
  check("the applicant can sign in", Boolean(applicant.token));

  // ---- the server issues a path -------------------------------------------
  const target = await api(applicant.token, "/api/onboarding/documents/target", {
    method: "POST",
    body: JSON.stringify({ kind: "id", contentType: "image/png", sizeBytes: PNG.length }),
  });
  check("the server issues an upload path", target.status === 200,
    `status ${target.status}: ${JSON.stringify(target.body).slice(0, 200)}`);
  const path = String(target.body.storagePath ?? "");
  const bucket = String(target.body.bucket ?? "");
  check("prefixed with this account's auth id", path.startsWith(`${applicant.userId}/`), path || "no path");
  check("in the private documents bucket", bucket === "onboarding-docs", bucket || "no bucket");

  if (!path || !bucket) throw new Error("no usable path was issued; nothing further can be tested");

  // ---- THE THING NOTHING HAS EVER TESTED ----------------------------------
  // Real Supabase Storage, real row-level security, the applicant's own session.
  const upload = await applicant.client.storage.from(bucket).upload(path, PNG, {
    contentType: "image/png", upsert: false,
  });
  check("storage accepts the file from the applicant's own session", !upload.error,
    upload.error?.message ?? "");
  if (!upload.error) uploadedPath = path;

  // ---- and the policy is enforced, not merely present ---------------------
  // verify:rls proves this against a stub. This asks the live bucket.
  const foreign = `00000000-0000-4000-8000-000000000000/id/${randomUUID()}.png`;
  const intrusion = await applicant.client.storage.from(bucket).upload(foreign, PNG, {
    contentType: "image/png", upsert: false,
  });
  check("and refuses a file aimed at somebody else's folder", Boolean(intrusion.error),
    intrusion.error ? "" : "THE UPLOAD POLICY IS NOT ENFORCED ON THIS PROJECT");

  // ---- the server records it ----------------------------------------------
  const recorded = await api(applicant.token, "/api/onboarding/documents", {
    method: "POST",
    body: JSON.stringify({
      kind: "id", contentType: "image/png", sizeBytes: PNG.length,
      storagePath: path, originalName: "smoke.png",
    }),
  });
  check("the server records the upload", recorded.status === 201 || recorded.status === 200,
    `status ${recorded.status}: ${JSON.stringify(recorded.body).slice(0, 200)}`);

  const listed = await api(applicant.token, "/api/onboarding/documents");
  const checklist = (listed.body.checklist ?? []) as Array<{ id: string; uploaded: boolean }>;
  check("and it appears on the applicant's own checklist",
    checklist.some((item) => item.id === "id" && item.uploaded),
    JSON.stringify(checklist).slice(0, 200));
  check("the applicant's list still hands out no storage path",
    !JSON.stringify(listed.body).includes(path));

  // ---- an operator can open it -------------------------------------------
  if (operatorEmail && operatorPassword) {
    operator = await signIn("operator", operatorEmail, operatorPassword);
    check("the operator can sign in", Boolean(operator.token));

    const access = await api(operator.token, "/api/admin/document-access");
    check("and the auth database agrees they are an operator",
      access.status === 200 && access.body.ready === true,
      `status ${access.status}: ${String(access.body.reason ?? access.body.error ?? "")}`);

    // A signed URL, and then actually fetching it. A URL that is returned and
    // does not work is the failure this is looking for.
    const signed = await operator.client.storage.from(bucket).createSignedUrl(path, 120);
    check("an operator can sign a link to the document", !signed.error && Boolean(signed.data?.signedUrl),
      signed.error?.message ?? "");
    if (signed.data?.signedUrl) {
      const fetched = await fetch(signed.data.signedUrl);
      check("and the link actually serves the file", fetched.ok && Boolean(fetched.headers.get("content-type")?.includes("image")),
        `status ${fetched.status}, type ${fetched.headers.get("content-type")}`);
      const bytes = Buffer.from(await fetched.arrayBuffer());
      check("byte for byte what was uploaded", bytes.equals(PNG), `${bytes.length} bytes, expected ${PNG.length}`);
    }
  } else {
    console.log("  --  operator checks skipped (no SMOKE_OPERATOR_EMAIL / SMOKE_OPERATOR_PASSWORD)");
  }
} catch (error) {
  failures.push(`threw: ${error instanceof Error ? error.message : String(error)}`);
  console.error("\nUnhandled failure:", error instanceof Error ? error.message : error);
} finally {
  // Applicants deliberately cannot delete: an uploaded document is evidence.
  // Operators can, which is what a POPIA deletion request needs, so the object
  // is removed here when operator credentials were given.
  if (uploadedPath && operator) {
    const removed = await operator.client.storage.from("onboarding-docs").remove([uploadedPath]);
    console.log(removed.error
      ? `\n  !!  the uploaded object could NOT be removed: ${removed.error.message}\n      remove it by hand: ${uploadedPath}`
      : `\n  --  the uploaded object was removed`);
  } else if (uploadedPath) {
    console.log(`\n  --  the uploaded object was LEFT IN PLACE: ${uploadedPath}`);
    console.log("      applicants cannot delete, by design. Supply operator credentials to clean up.");
  }
  if (uploadedPath) {
    console.log("      the OnboardingDocument row remains: there is no route that deletes one, deliberately.");
  }
}

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  console.log("Failed:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log("Document upload works against the real bucket, and the upload policy is enforced.");
