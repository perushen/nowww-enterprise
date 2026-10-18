import { resolveIdentity } from "@/lib/auth/identity";
import { jsonCreated, jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { ParcelIssueError, reportParcelIssue } from "@/lib/parcel";
import { readJsonObject, ValidationError } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to report a parcel issue.", 401);
  const limited = enforce(req, "support", identity.userId);
  if (limited) return limited;
  try {
    const { id } = await params;
    const result = await reportParcelIssue(id, identity.userId, await readJsonObject(req));
    return result.replayed ? jsonOk(result) : jsonCreated(result);
  } catch (error) {
    if (error instanceof ValidationError) return jsonError(error.message, 400);
    if (error instanceof ParcelIssueError) return jsonError(error.message, error.status);
    console.error("[parcel.issue]", error instanceof Error ? error.name : typeof error, String((error as { code?: unknown })?.code ?? ""));
    return jsonError("Your parcel issue could not be saved. Check Support before retrying.", 503);
  }
}
