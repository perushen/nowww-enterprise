import { NextResponse } from "next/server";
import { getVertexClient, vertexConfigured, VERTEX_MODEL } from "@/lib/ai/vertex";
import { resolveIdentity } from "@/lib/auth/identity";
import { NOAH_PERSONALITY } from "@/lib/tone";

import { enforceShared } from "@/lib/rate-limit-store";

export const runtime = "nodejs";

/**
 * Suggestions from an external model, served by Google Cloud Vertex AI.
 *
 * This endpoint was open to the internet, unlimited, and billed per call
 * against a configured key — so anyone could drain the account. It also
 * forwarded a caller's location and free-text request to a third-party AI
 * provider with no consent gate, which is precisely the transfer that was
 * refused during review.
 *
 * It now requires a signed-in caller, is rate limited, and will not send
 * anything outside NOWWW unless the transfer has been explicitly enabled. The
 * default is off: sending someone's location to a third party should be a
 * decision that was made, not one that happened. Google is a third party here
 * the same as any other, so moving to Vertex does not retire the gate.
 *
 * Noah's own suggestions do not use this. `/api/agent/order` matches the
 * catalogue locally and never leaves the platform.
 */

type RecommendBody = {
  userLocation?: string;
  preferences?: string[] | string;
  city?: string;
};

// §7 asks for ONE Noah. Wherever he speaks he reads from the same disposition,
// rather than each endpoint writing its own two-line sketch of him and drifting.
const SYSTEM_INSTRUCTION = `You are Noah from nowww - personal concierge for a South African super app (rides, delivery, groceries, beauty, liquor 18+).

${NOAH_PERSONALITY}

Never name competitor apps.
Return only valid JSON matching this shape:
{
  "summary": string,
  "recommendations": [
    {
      "service": "DELIVERY" | "RIDE" | "GROCERY" | "OTHER",
      "title": string,
      "reason": string,
      "etaMinutes": number,
      "priority": "high" | "medium" | "low"
    }
  ],
  "tips": string[]
}`;

/** Off unless someone has decided otherwise, and recorded that decision. */
function externalAiAllowed() {
  return process.env.NOWWW_ALLOW_EXTERNAL_AI === "true";
}

function preferencesToText(preferences: RecommendBody["preferences"]) {
  if (!preferences) return "general convenience";
  if (Array.isArray(preferences)) return preferences.join(", ");
  return preferences;
}

export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Sign in to use suggestions" }, { status: 401 });
  }

  // Each call is billed by the provider.
  const limited = await enforceShared(req, "externalAi", identity.userId, "Too many suggestion requests. Wait a moment and try again.");
  if (limited) return limited;

  if (!externalAiAllowed()) {
    return NextResponse.json(
      {
        error: "Suggestions from an external model are not enabled.",
        reason:
          "Sending a customer's location and request to a third-party AI provider needs an explicit decision. Set NOWWW_ALLOW_EXTERNAL_AI=true once that transfer is approved.",
        // Noah still works without this; it searches the catalogue locally.
        alternative: "/api/agent/order",
      },
      { status: 503 },
    );
  }

  let body: RecommendBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  // null and [] are valid JSON: req.json() returns them and the catch above
  // never runs, so body.userLocation below would be an uncaught TypeError.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Send a JSON object." }, { status: 400 });
  }

  const userLocation = body.userLocation?.trim().slice(0, 200);
  if (!userLocation) {
    return NextResponse.json({ error: "userLocation is required" }, { status: 400 });
  }

  const city = body.city?.trim().slice(0, 100) || "South Africa";
  const prefs = preferencesToText(body.preferences).slice(0, 500);

  if (!vertexConfigured()) {
    // Configuration state, not a hint at how to obtain a credential.
    return NextResponse.json({ error: "Suggestions are unavailable" }, { status: 503 });
  }

  try {
    const vertex = getVertexClient();

    const response = await vertex.models.generateContent({
      model: VERTEX_MODEL,
      // Only what the caller typed. No account, catalogue, order history or
      // stored address is ever included.
      contents: `Recommend services near "${userLocation}" in ${city}.
User asked for: ${prefs}.
Suggest 3-5 options with rough ETA and short reasons for local SA context. Summary should sound like Noah speaking to the customer.`,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.6,
        responseMimeType: "application/json",
      },
    });

    const content = response.text ?? "";
    let parsed: unknown = null;

    try {
      const cleaned = content
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = null;
    }

    return NextResponse.json({
      model: VERTEX_MODEL,
      recommendations: parsed ?? content,
      raw: parsed ? undefined : content,
      // Said plainly, because the customer's words left the platform.
      externalProvider: "google-vertex-ai",
    });
  } catch (err) {
    // The provider's own error can disclose project and credential state, so it
    // is logged rather than returned.
    console.error("[api/ai/recommend]", err instanceof Error ? err.message : "AI request failed");
    return NextResponse.json({ error: "Suggestions are unavailable right now" }, { status: 502 });
  }
}
