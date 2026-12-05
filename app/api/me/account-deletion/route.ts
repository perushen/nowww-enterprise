import { jsonError, jsonOk } from "@/lib/api";
import { identityFromBearer, resolveIdentity } from "@/lib/auth/identity";
import { prisma } from "@/lib/prisma";
import { actorRoleForBooking, newReference } from "@/lib/support";
import type { Prisma } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUBJECT = "Account deletion request";
const BODY = "I am requesting permanent deletion of my NOWWW account and associated personal data, subject to information NOWWW is required to retain.";
const headers = { "Cache-Control": "private, no-store" };
const select = { reference: true, status: true, createdAt: true } as const;
// Native requests must stay bound to their explicit bearer, even if a cookie
// happens to identify a different account on the same device.
const getIdentity = (req: Request) => req.headers.has("authorization")
  ? identityFromBearer(req)
  : resolveIdentity(req);

function requestWhere(raisedById: string): Prisma.SupportCaseWhereInput {
  return { raisedById, bookingId: null, category: "OTHER", subject: SUBJECT,
    messages: { some: { authorId: raisedById, internal: false, body: BODY } } };
}

export async function GET(req: Request) {
  const identity = await getIdentity(req);
  if (identity?.mode !== "supabase") return jsonError("Sign in to check your request.", 401);
  try {
    const request = await prisma.supportCase.findFirst({
      where: requestWhere(identity.userId), orderBy: { createdAt: "desc" }, select,
    });
    return jsonOk({ request }, { headers });
  } catch {
    return jsonError("Could not check your deletion request. Try again.", 503);
  }
}

export async function POST(req: Request) {
  const identity = await getIdentity(req);
  if (identity?.mode !== "supabase") return jsonError("Sign in to request deletion.", 401);
  // Deliberately no actor, contact details, note or booking ID from the caller.
  // JSON-only plus the same-origin check protects the cookie-based web path.
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return jsonError("Request origin is not allowed.", 403);
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return jsonError("Send a JSON object.", 415);
  }
  let body: { confirmed?: unknown };
  try { body = await req.json(); }
  catch { return jsonError("Invalid JSON.", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return jsonError("Send a JSON object.", 400);
  if (Object.keys(body).length !== 1 || body.confirmed !== true) return jsonError("Confirm the request first.", 400);

  const userId = identity.userId;
  const raisedAs = await actorRoleForBooking(userId, identity.role);
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      // A retry after a lost response returns the same open case. A serializable
      // transaction prevents concurrent taps from opening two operator cases.
      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.supportCase.findFirst({
          where: { ...requestWhere(userId), status: { in: ["OPEN", "IN_PROGRESS", "WAITING_ON_CUSTOMER"] } },
          orderBy: { createdAt: "desc" }, select,
        });
        if (existing) return { request: existing, created: false };
        const request = await tx.supportCase.create({
          data: {
            reference: newReference(), raisedById: userId, raisedAs, category: "OTHER",
            subject: SUBJECT, messages: { create: { authorId: userId, authorType: raisedAs, body: BODY } },
          },
          select,
        });
        return { request, created: true };
      }, { isolationLevel: "Serializable" });
      return jsonOk({ request: result.request }, { headers, status: result.created ? 201 : 200 });
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code !== "P2034" && code !== "P2002") break;
    }
  }
  return jsonError("We could not confirm that your request was recorded. Check your request status before trying again.", 503);
}
