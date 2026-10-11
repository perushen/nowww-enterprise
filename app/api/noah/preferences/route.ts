import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { authJson, sameOriginAuthRequest } from "@/lib/auth/http";
import { enforceShared } from "@/lib/rate-limit-store";
import { readProfileOperation } from "@/lib/noah-customer-profile";
import { changeCustomerProfile, CustomerProfileError, loadCustomerProfile, mayPersonalise } from "@/lib/noah-customer-profile-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const error = (message: string, status: number) => authJson({ error: message }, status);

export async function GET(req: Request) {
  try {
    const actor = await resolveIdentity(req);
    if (!mayPersonalise(actor)) return error("Sign in with a customer account to manage Noah’s memory.", 401);
    const limited = await enforceShared(req, "publicRead", actor.userId); if (limited) { limited.headers.set("Cache-Control", "no-store"); return limited; }
    return authJson({ customerId: actor.userId, profile: await loadCustomerProfile(actor) });
  } catch (e) { return error(e instanceof CustomerProfileError ? e.message : "Preferences are temporarily unavailable.", e instanceof CustomerProfileError ? e.status : 503); }
}
async function change(req: Request, deleting: boolean) {
  try {
    if (!sameOriginAuthRequest(req)) return error("Use this site's preference controls to save changes.", 403);
    const actor = await resolveIdentity(req);
    if (!mayPersonalise(actor)) return error("Sign in with a customer account to manage Noah’s memory.", 401);
    const limited = await enforceShared(req, "publicRead", actor.userId); if (limited) { limited.headers.set("Cache-Control", "no-store"); return limited; }
    const text = await req.text(); if (text.length > 4000) return error("Preference update is too large.", 400);
    let body; try { body = JSON.parse(text); } catch { return error("Invalid preference update.", 400); }
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => !["operation", "expectedUpdatedAt", "customerId"].includes(k)) || !Object.hasOwn(body, "expectedUpdatedAt") || (body.expectedUpdatedAt !== null && (typeof body.expectedUpdatedAt !== "string" || body.expectedUpdatedAt.length > 30))) return error("Invalid preference update.", 400);
    if (body.customerId !== actor.userId) return error("Your signed-in account changed. Reload preferences before saving.", 409);
    const operation = deleting ? readProfileOperation({ op: "delete" }) : readProfileOperation(body.operation);
    if (!operation || deleting && Object.hasOwn(body, "operation")) return error("Invalid preference choices.", 400);
    const profile = await prisma.$transaction(tx => changeCustomerProfile(tx, actor, operation, body.expectedUpdatedAt));
    return authJson({ profile });
  } catch (e) { return error(e instanceof CustomerProfileError ? e.message : "Could not save preferences. Reload them before trying again.", e instanceof CustomerProfileError ? e.status : 503); }
}
export async function PATCH(req: Request) { return change(req, false); }
export async function DELETE(req: Request) { return change(req, true); }
