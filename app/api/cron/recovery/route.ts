import { timingSafeEqual } from "node:crypto";
import { jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";
import { runRecoverySweep } from "@/lib/recovery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The scheduled recovery sweep.
 *
 * Two ways in, both authenticated: Vercel's cron with `CRON_SECRET`, or an
 * operator running it by hand. There is deliberately no unauthenticated path —
 * this endpoint cancels orders and moves money.
 */

function authorisedCron(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const header = req.headers.get("authorization")?.trim();
  if (!header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function run(req: Request) {
  if (!authorisedCron(req)) {
    // Not the scheduler; an operator may still run it manually.
    const denied = await requireAdminApi(req);
    if (denied) return denied;
  }

  const startedAt = Date.now();
  const result = await runRecoverySweep();
  const payload = { ...result, durationMs: Date.now() - startedAt, ranAt: new Date().toISOString() };
  console.info("[cron.recovery]", payload);
  // Errors inside the sweep are reported, not thrown: one failing step must not
  // stop the others from running on the next tick.
  return result.errors.length ? jsonError("Recovery completed with errors", 207, payload) : jsonOk(payload);
}

export async function GET(req: Request) {
  return run(req);
}

export async function POST(req: Request) {
  return run(req);
}
