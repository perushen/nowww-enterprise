import { getXaiClient, XAI_MODEL } from "@/lib/ai/xai";
import { createBooking, isServiceType, type ServiceType } from "@/lib/bookings";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { quoteProduct } from "@/lib/ride/pricing";
import { MAP_DEFAULTS } from "@/lib/mapbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AgentBody = {
  message?: string;
  location?: { lat?: number; lng?: number; city?: string };
  history?: Array<{ role?: string; content?: string }>;
};

type AgentPlan = {
  reply: string;
  actions: Array<{
    type: ServiceType | string;
    title: string;
    notes?: string;
    estimatedTotal?: number;
    createBooking?: boolean;
  }>;
  needsClarification?: boolean;
};

const BASE_FARES: Partial<Record<ServiceType, number>> = {
  RIDE: 89,
  GROCERY: 120,
  DELIVERY: 55,
  PHARMACY: 95,
  LIQUOR: 180,
  CANNABIS: 220,
  FASHION: 250,
  BEAUTY: 190,
  HOTEL: 1200,
  FLIGHT: 1500,
  OTHER: 75,
};

function fallbackPlan(message: string): AgentPlan {
  const lower = message.toLowerCase();
  const actions: AgentPlan["actions"] = [];

  if (/ride|taxi|airport|uber|lift|cab/.test(lower)) {
    actions.push({
      type: "RIDE",
      title: "Ride booking",
      notes: "Pickup to dropoff",
      estimatedTotal: 89,
      createBooking: true,
    });
  }
  if (/sushi|food|grocery|braai|meal|restaurant|eat/.test(lower)) {
    actions.push({
      type: "GROCERY",
      title: "Food / grocery order",
      estimatedTotal: 185,
      createBooking: true,
    });
  }
  if (/hotel|stay|accommodation|cape town|room/.test(lower)) {
    actions.push({
      type: "HOTEL",
      title: "Hotel reservation",
      estimatedTotal: 1200,
      createBooking: true,
    });
  }
  if (/wine|liquor|gin|beer|spirit|bottle/.test(lower)) {
    actions.push({
      type: "LIQUOR",
      title: "Liquor delivery (18+)",
      estimatedTotal: 280,
      createBooking: true,
    });
  }
  if (/fashion|sneaker|outfit|clothes|shirt/.test(lower)) {
    actions.push({
      type: "FASHION",
      title: "Fashion order",
      estimatedTotal: 450,
      createBooking: true,
    });
  }
  if (/beauty|makeup|skincare|serum|fragrance/.test(lower)) {
    actions.push({
      type: "BEAUTY",
      title: "Beauty order",
      estimatedTotal: 320,
      createBooking: true,
    });
  }
  if (/pharmacy|pharma|script|medicine|vitamin|meds/.test(lower)) {
    actions.push({
      type: "PHARMACY",
      title: "Pharmacy order",
      estimatedTotal: 145,
      createBooking: true,
    });
  }
  if (/cannabis|weed|edible/.test(lower)) {
    actions.push({
      type: "CANNABIS",
      title: "Cannabis order (18+)",
      estimatedTotal: 280,
      createBooking: true,
    });
  }

  if (actions.length === 0) {
    return {
      reply:
        "I can book rides, food, fashion, beauty, pharma, liquor, hotels and more. Tell me what you need - for example: “ride to the airport and sushi for two”.",
      actions: [],
      needsClarification: true,
    };
  }

  const list = actions.map((a) => `• ${a.title}`).join("\n");
  return {
    reply: `Got it. I will handle:\n${list}\n\nConfirming and creating bookings now…`,
    actions,
  };
}

async function planWithGrok(
  message: string,
  city: string,
  history: AgentBody["history"],
): Promise<AgentPlan> {
  if (!process.env.XAI_API_KEY) {
    return fallbackPlan(message);
  }

  const grok = getXaiClient();
  const historyText = (history ?? [])
    .slice(-6)
    .map((h) => `${h.role ?? "user"}: ${h.content ?? ""}`)
    .join("\n");

  const completion = await grok.chat.completions.create({
    model: XAI_MODEL,
    temperature: 0.4,
    messages: [
      {
        role: "system",
        content: `You are the nowww AI ordering agent for South Africa (focus city: ${city}).
You orchestrate multi-service orders: RIDE, GROCERY, DELIVERY, PHARMACY, LIQUOR, CANNABIS, FASHION, BEAUTY, HOTEL, FLIGHT, OTHER.
Rules:
- Be concise, warm, practical.
- Liquor and cannabis are 18+ only; mention ID check when relevant.
- Prefer creating bookings when the user intent is clear.
- Return ONLY valid JSON:
{
  "reply": string,
  "needsClarification": boolean,
  "actions": [
    {
      "type": "RIDE"|"GROCERY"|"DELIVERY"|"PHARMACY"|"LIQUOR"|"CANNABIS"|"FASHION"|"BEAUTY"|"HOTEL"|"FLIGHT"|"OTHER",
      "title": string,
      "notes": string,
      "estimatedTotal": number,
      "createBooking": boolean
    }
  ]
}`,
      },
      {
        role: "user",
        content: `Conversation:\n${historyText}\n\nLatest message: ${message}\nCity: ${city}\nPlan actions and reply.`,
      },
    ],
  });

  const content = completion.choices[0]?.message?.content ?? "";
  try {
    const cleaned = content
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned) as AgentPlan;
    if (!parsed.reply) throw new Error("missing reply");
    return {
      reply: parsed.reply,
      needsClarification: Boolean(parsed.needsClarification),
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    };
  } catch {
    return {
      reply: content || "I can help with that. Could you add a bit more detail?",
      actions: fallbackPlan(message).actions,
    };
  }
}

export async function POST(req: Request) {
  let body: AgentBody;
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  const message = body.message?.trim();
  if (!message) return jsonError("message is required", 400);

  const city = body.location?.city?.trim() || "Durban";
  const lat = body.location?.lat ?? MAP_DEFAULTS.center.lat;
  const lng = body.location?.lng ?? MAP_DEFAULTS.center.lng;

  try {
    const plan = await planWithGrok(message, city, body.history);
    const bookingIds: string[] = [];
    const created: Array<{
      id: string;
      type: string;
      title: string;
      total: number;
    }> = [];

    for (const action of plan.actions) {
      if (!action.createBooking) continue;
      const typeRaw = String(action.type || "OTHER").toUpperCase();
      const type: ServiceType = isServiceType(typeRaw) ? typeRaw : "OTHER";

      let total =
        Number(action.estimatedTotal) || BASE_FARES[type] || BASE_FARES.OTHER!;

      if (type === "RIDE") {
        const quote = quoteProduct(
          "go",
          { lat, lng },
          {
            lat: MAP_DEFAULTS.places.airport.lat,
            lng: MAP_DEFAULTS.places.airport.lng,
          },
        );
        if (quote) total = quote.fare.total;
      }

      const booking = await createBooking({
        type,
        total,
        pickup: {
          address: city,
          city,
          lat,
          lng,
        },
        dropoff:
          type === "RIDE"
            ? {
                address: MAP_DEFAULTS.places.airport.label,
                city,
                lat: MAP_DEFAULTS.places.airport.lat,
                lng: MAP_DEFAULTS.places.airport.lng,
              }
            : { address: city, city, lat, lng },
        aiAgentLog: {
          source: "agent-order",
          message,
          title: action.title,
          notes: action.notes,
          planReply: plan.reply,
        },
      });

      bookingIds.push(booking.id);
      created.push({
        id: booking.id,
        type,
        title: action.title,
        total,
      });
    }

    let reply = plan.reply;
    if (created.length > 0) {
      const lines = created
        .map(
          (c) =>
            `• ${c.title} (${c.type}) - R ${c.total.toFixed(0)} · ref ${c.id.slice(0, 10)}…`,
        )
        .join("\n");
      reply += `\n\nBookings created:\n${lines}\n\nYou can pay or track them in Orders.`;
    }

    return jsonOk({
      reply,
      bookingId: bookingIds[0] ?? null,
      bookingIds,
      bookings: created,
      actions: plan.actions,
      needsClarification: plan.needsClarification ?? false,
      model: process.env.XAI_API_KEY ? XAI_MODEL : "fallback",
    });
  } catch (err) {
    console.error("[api/agent/order]", err);
    return jsonError(getErrorMessage(err, "Agent failed"), 500);
  }
}
