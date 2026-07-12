import { NextResponse } from "next/server";
import { handleOzowNotify } from "@/lib/payments";
import { hasOzow } from "@/lib/ozow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Ozow server-to-server notify (NotifyUrl).
 * Accepts POST (form or JSON) and GET query params.
 *
 * Configure in Ozow merchant portal:
 *   https://YOUR_DOMAIN/api/webhooks/ozow
 */
async function parsePayload(req: Request): Promise<Record<string, string>> {
  const contentType = req.headers.get("content-type") || "";

  if (req.method === "GET") {
    const out: Record<string, string> = {};
    new URL(req.url).searchParams.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }

  if (contentType.includes("application/json")) {
    const json = (await req.json()) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(json)) {
      if (v != null) out[k] = String(v);
    }
    return out;
  }

  // application/x-www-form-urlencoded or multipart
  const text = await req.text();
  const out: Record<string, string> = {};
  const params = new URLSearchParams(text);
  params.forEach((v, k) => {
    out[k] = v;
  });
  // Also try JSON body fallback
  if (Object.keys(out).length === 0 && text.trim().startsWith("{")) {
    try {
      const json = JSON.parse(text) as Record<string, unknown>;
      for (const [k, v] of Object.entries(json)) {
        if (v != null) out[k] = String(v);
      }
    } catch {
      /* ignore */
    }
  }
  return out;
}

async function handle(req: Request) {
  if (!hasOzow()) {
    return NextResponse.json(
      { error: "Ozow not configured" },
      { status: 503 },
    );
  }

  try {
    const payload = await parsePayload(req);
    console.info("[ozow.notify]", {
      ref: payload.TransactionReference,
      status: payload.Status,
      tx: payload.TransactionId,
    });

    const result = await handleOzowNotify(payload);
    if (!result.ok) {
      console.warn("[ozow.notify] not settled", result);
    }

    // Ozow expects a simple OK response
    return new NextResponse("OK", {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  } catch (err) {
    console.error("[ozow.notify]", err);
    return NextResponse.json({ error: "notify failed" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  return handle(req);
}

export async function GET(req: Request) {
  return handle(req);
}
