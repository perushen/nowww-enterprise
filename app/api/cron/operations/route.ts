import { cronAuth } from "@/lib/cron-auth";
import { runOperationsRecovery } from "@/lib/operations-recovery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

async function run(req: Request) {
  const auth = cronAuth(req);
  if (!auth.ok) return Response.json({ error: "Unauthorized", cronAuth: auth.diagnostic }, { status: 401 });
  const startedAt = Date.now();
  const result = await runOperationsRecovery();
  return Response.json({ ...result, durationMs: Date.now() - startedAt, ranAt: new Date().toISOString() }, {
    status: result.errors.length ? 207 : 200,
  });
}

export async function GET(req: Request) { return run(req); }
export async function POST(req: Request) { return run(req); }
