import { NextResponse } from "next/server";
import { jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";
import { cronAuth } from "@/lib/cron-auth";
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

async function run(req: Request) {
  const auth = cronAuth(req);
  if (!auth.ok) {
    // Not the scheduler; an operator may still run it manually.
    const denied = await requireAdminApi(req);
    if (denied) {
      // The refusal is unchanged; it now also says why the scheduler's
      // credential did not match, which is safe to say (lib/cron-auth.ts) and
      // was otherwise impossible to learn from a phone.
      const body = (await denied.json()) as Record<string, unknown>;
      return NextResponse.json({ ...body, cronAuth: auth.diagnostic }, { status: denied.status });
    }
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
