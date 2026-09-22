import { cronAuth } from "@/lib/cron-auth";
import { flushDeliveries } from "@/lib/push/queue";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;
export async function GET(req: Request) {
  const auth = cronAuth(req);
  if (!auth.ok) {
    // Says why, never what the secret is: see lib/cron-auth.ts.
    return Response.json({ error: "Unauthorized", cronAuth: auth.diagnostic }, { status: 401 });
  }
  return Response.json(await flushDeliveries(50));
}
