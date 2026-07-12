import OpenAI from "openai";

/**
 * SpaceXAI / xAI client (OpenAI-compatible).
 * Server-side only — never import this into client components.
 */
export function getXaiClient() {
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
