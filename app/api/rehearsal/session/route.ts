import { NextResponse } from "next/server";
import { resolveIdentity } from "@/lib/auth/identity";
import { rehearsalScope, verifiedRehearsalRole } from "@/lib/auth/rehearsal-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const respond = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "Vary": "Cookie" },
});

export async function GET(req: Request) {
  const scope = rehearsalScope(req, process.env);
  if (!scope) return respond({error:"Not found"},404);
  // Scope refuses Authorization, demo headers and cross-site-origin requests.
  // Only the existing Supabase cookie -> verified DB actor path can succeed.
  const actor = await resolveIdentity(req);
  if (!actor) return respond({error:"Sign in to the rehearsal"},401);
  const role = verifiedRehearsalRole(actor,scope);
  if (!role) return respond({error:"Not in the rehearsal cohort"},403);
  return respond({role,testOnly:true});
}
