import { jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";
import { requireAdminApi, getAdminSession } from "@/lib/auth/admin";
import { resolveIdentity } from "@/lib/auth/identity";
import { enforceShared } from "@/lib/rate-limit-store";
import { CUSTOMER_ID_CHECKLIST, DRIVER_DOC_CHECKLIST, MERCHANT_DOC_CHECKLIST } from "@/lib/onboarding";
import { UPLOAD_NOTICE } from "@/lib/onboarding-uploads";
import { SIGNED_URL_SECONDS, StorageError, storageForCaller } from "@/lib/storage/onboarding-bucket";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The documents behind one application, for the person deciding on it.
 *
 * The queue itself deliberately does not carry these. A link here is live for
 * two minutes and is minted per request, so a queue response cannot become a
 * page full of durable links to strangers' identity documents sitting in a
 * browser cache or a screenshot.
 *
 * Links are signed with the operator's own Supabase session, not with a
 * service-role key. That means `onboarding_docs_read_operator` -- a policy that
 * `npm run verify:rls` proves against a real PostgreSQL -- is what actually
 * permits the read. It also means an operator this platform trusts can still be
 * refused by the database if the two role systems disagree, which is a real
 * configuration fault and is reported as one rather than looking like an empty
 * queue.
 */

/** CUSTOMER is a person proving their identity for Control Room; `id` is then their user id. */
const ACTORS = { DRIVER: DRIVER_DOC_CHECKLIST, MERCHANT: MERCHANT_DOC_CHECKLIST, CUSTOMER: CUSTOMER_ID_CHECKLIST } as const;
type Actor = keyof typeof ACTORS;

/** Who to record as having been issued the link. */
async function operatorRef(req: Request, email?: string): Promise<string | null> {
  const identity = await resolveIdentity(req);
  if (identity?.role === "ADMIN") return identity.userId;
  if (!email) return null;
  const known = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  return known?.id ?? email;
}

async function _get(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);

  const url = new URL(req.url);
  const actor = String(url.searchParams.get("actor") || "").toUpperCase() as Actor;
  const id = (url.searchParams.get("id") || "").trim();
  /**
   * One kind, when that is all the operator needs.
   *
   * Setting up a payout needs the bank letter and nothing else. Signing links to
   * somebody's ID and licence as a side effect of paying them is more of their
   * documents opened, and more marked as looked at, than the task called for.
   */
  const kind = (url.searchParams.get("kind") || "").trim().toLowerCase();
  if (!ACTORS[actor]) return jsonError("Ask for a DRIVER, a MERCHANT or a CUSTOMER.", 400);
  if (!id) return jsonError("Which application?", 400);
  if (kind && !ACTORS[actor].some((entry) => entry.id === kind)) {
    return jsonError("That is not a document this application asks for.", 400);
  }

  const limited = await enforceShared(req, "documents", session.email || "operator");
  if (limited) return limited;

  const applicant =
    actor === "DRIVER"
      ? await prisma.driver.findUnique({ where: { id }, select: { userId: true } })
      : actor === "MERCHANT"
        ? await prisma.vendor.findUnique({ where: { id }, select: { userId: true } })
        : await prisma.user.findUnique({ where: { id }, select: { id: true } }).then((u) => (u ? { userId: u.id } : null));
  if (!applicant) return jsonError("That application no longer exists.", 404);

  const rows = await prisma.onboardingDocument.findMany({
    where: { userId: applicant.userId, ...(kind ? { kind } : {}) },
    orderBy: { uploadedAt: "desc" },
    select: {
      id: true, kind: true, storagePath: true, contentType: true,
      sizeBytes: true, originalName: true, uploadedAt: true, reviewedAt: true,
    },
  });

  let storage;
  try {
    storage = await storageForCaller(req);
  } catch (err) {
    if (err instanceof StorageError) return jsonError(err.message, err.status);
    throw err;
  }

  const labels = new Map(ACTORS[actor].map((entry) => [entry.id as string, entry.label as string]));
  const signed: string[] = [];
  const documents = await Promise.all(
    rows.map(async (row) => {
      const link = await storage.signedReadUrl(row.storagePath, SIGNED_URL_SECONDS);
      if (link) signed.push(row.id);
      return {
        id: row.id,
        kind: row.kind,
        label: labels.get(row.kind) ?? row.kind,
        contentType: row.contentType,
        sizeBytes: row.sizeBytes,
        originalName: row.originalName,
        uploadedAt: row.uploadedAt,
        /** Null when the database refused the read. Never a path. */
        url: link,
        expiresInSeconds: link ? SIGNED_URL_SECONDS : null,
        previouslyIssuedAt: row.reviewedAt,
      };
    }),
  );

  if (signed.length) {
    const by = await operatorRef(req, session.email);
    // Recorded when a link is issued, which is the closest thing this system can
    // observe. It is not proof anybody read the document, and nothing here calls
    // it that.
    await prisma.onboardingDocument.updateMany({
      where: { id: { in: signed } },
      data: { reviewedAt: new Date(), reviewedById: by },
    });
  }

  // Narrowed to one kind, "what is still missing" would be a lie about the rest
  // of the checklist, so it is only answered when the whole checklist was asked
  // for.
  const missing = kind
    ? []
    : ACTORS[actor]
        .filter((entry) => entry.required && !rows.some((row) => row.kind === entry.id))
        .map((entry) => entry.label);

  return jsonOk({
    documents,
    missingRequired: missing,
    /**
     * False when the storage policies refused this operator every link they
     * asked for. That is almost always one thing: this platform decides who is
     * an operator from ADMIN_EMAILS, and the bucket decides from
     * public.profiles.role, and the two have not been told the same thing.
     */
    operatorStorageReady: rows.length === 0 || signed.length > 0,
    remedy:
      rows.length > 0 && signed.length === 0
        ? "The database refused every link. This operator's row in public.profiles is not ADMIN, so onboarding_docs_read_operator does not match them."
        : null,
    // One sentence, defined next to the data so it cannot soften here.
    notice: UPLOAD_NOTICE,
  });
}

export const GET = observed("/api/admin/approvals/documents", _get);
