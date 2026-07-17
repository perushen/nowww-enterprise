import { NextResponse } from "next/server";
import { getXaiClient, XAI_MODEL } from "@/lib/ai/xai";

export const runtime = "nodejs";

type RecommendBody = {
  userLocation?: string;
  preferences?: string[] | string;
  city?: string;
};

function preferencesToText(preferences: RecommendBody["preferences"]) {
  if (!preferences) return "general convenience";
  if (Array.isArray(preferences)) return preferences.join(", ");
  return preferences;
}

export async function POST(req: Request) {
  let body: RecommendBody;

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const userLocation = body.userLocation?.trim();
  if (!userLocation) {
    return NextResponse.json(
      { error: "userLocation is required" },
      { status: 400 },
    );
  }

  const city = body.city?.trim() || "South Africa";
  const prefs = preferencesToText(body.preferences);

  if (!process.env.XAI_API_KEY) {
    return NextResponse.json(
      {
        error: "XAI_API_KEY is not configured",
        hint: "Add XAI_API_KEY to .env from https://console.x.ai",
      },
      { status: 503 },
    );
  }

  try {
    const grok = getXaiClient();

    const completion = await grok.chat.completions.create({
      model: XAI_MODEL,
      temperature: 0.6,
      messages: [
        {
          role: "system",
          content: `You are Noah from nowww - personal concierge for a South African super app (rides, delivery, groceries, beauty, liquor 18+, cannabis 18+).
Write as Noah in a warm, concise, practical voice. Never name competitor apps.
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
}`,
        },
        {
          role: "user",
          content: `Recommend services near "${userLocation}" in ${city}.
User asked for: ${prefs}.
Suggest 3-5 options with rough ETA and short reasons for local SA context. Summary should sound like Noah speaking to the customer.`,
        },
      ],
    });

    const content = completion.choices[0]?.message?.content ?? "";
    let parsed: unknown = null;

    try {
      const cleaned = content
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      parsed = JSON.parse(cleaned);
    } catch {
      // Fall back to raw text if model didn't return pure JSON
      parsed = null;
    }

    return NextResponse.json({
      model: XAI_MODEL,
      recommendations: parsed ?? content,
      raw: parsed ? undefined : content,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI request failed";
    console.error("[api/ai/recommend]", message);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
