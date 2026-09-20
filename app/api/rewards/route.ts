import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { rewardStatement } from "@/lib/rewards";
import { enforce } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Someone's own credit, and where every cent of it came from.
 *
 * Returns reversed and expired entries as well as live ones. "Where did my
 * credit go?" has to be answerable, and an entry that quietly disappears from a
 * statement is how a rewards scheme loses the only thing it has. The terms
 * actually in force are returned with it rather than living in a page nobody
 * reads.
 */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);
  const limited = enforce(req, "chatPoll", identity.userId);
  if (limited) return limited;

  const take = Number(new URL(req.url).searchParams.get("take") ?? 50);
  return jsonOk(await rewardStatement(identity.userId, Number.isFinite(take) ? take : 50));
}
