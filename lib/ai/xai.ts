import OpenAI from "openai";

/**
 * SpaceXAI / xAI client (OpenAI-compatible).
 * Server-side only — never import this into client components.
 */

/**
 * Test seam, mirroring lib/prisma.ts, lib/stripe.ts and lib/supabase/verify.ts.
 *
 * Without it an isolated suite exercising the recommendation route makes real
 * outbound calls to a third party during `npm test`. Nothing in the application
 * sets this.
 */
const globalForXai = globalThis as unknown as { xaiClient?: OpenAI };

export function getXaiClient() {
  if (globalForXai.xaiClient) return globalForXai.xaiClient;

  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) {
    throw new Error("Missing XAI_API_KEY. Add it to your .env file.");
  }

  return new OpenAI({
    apiKey,
    baseURL: "https://api.x.ai/v1",
  });
}

export const XAI_MODEL = process.env.XAI_MODEL ?? "grok-4.5";
