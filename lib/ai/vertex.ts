import { GoogleGenAI } from "@google/genai";

/**
 * Google Cloud Vertex AI, authenticated with Application Default Credentials.
 * Server-side only — never import this into client components.
 *
 * ADC is resolved by google-auth-library in its usual order: an explicit
 * credentials file, a developer's gcloud login, or the metadata server on a
 * Google runtime. A serverless host has none of those, so a service account may
 * also be supplied inline as JSON. Nothing here reads a bare API key: the point
 * of ADC is that the credential is issued and rotated by Google rather than
 * pasted into an environment variable.
 */

/** Test seam, mirroring lib/prisma.ts, lib/stripe.ts and lib/supabase/verify.ts. */
const globalForVertex = globalThis as unknown as { vertexClient?: GoogleGenAI };

export const VERTEX_MODEL = process.env.VERTEX_MODEL ?? "gemini-2.5-flash";

/** us-central1 has the widest model availability; override per deployment. */
export const VERTEX_LOCATION = process.env.GOOGLE_CLOUD_LOCATION ?? "us-central1";

export function vertexProject() {
  return (
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCP_PROJECT_ID ||
    undefined
  );
}

/**
 * A service account supplied as JSON, for hosts with no metadata server.
 *
 * Returned as parsed credentials rather than written to disk: a temporary file
 * holding a private key outlives the request that needed it.
 */
function inlineCredentials() {
  const raw = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON?.trim();
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as { client_email?: string; private_key?: string };
    if (!parsed.client_email || !parsed.private_key) return undefined;
    return parsed;
  } catch {
    // Never echo the value; a malformed credential is reported as absent.
    return undefined;
  }
}

/**
 * How the caller would authenticate, without revealing anything about the
 * credential itself. Used by the operations console to show configuration state.
 */
export function credentialSource(): "inline-service-account" | "credentials-file" | "ambient-adc" | "none" {
  if (inlineCredentials()) return "inline-service-account";
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return "credentials-file";
  // A metadata server or a developer's gcloud login cannot be detected without
  // attempting a token request, so this is a possibility rather than a promise.
  if (process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT_ID) return "ambient-adc";
  return "none";
}

/** True when there is a project to bill and some credential to try. */
export function vertexConfigured() {
  return Boolean(vertexProject()) && credentialSource() !== "none";
}

export function getVertexClient(): GoogleGenAI {
  if (globalForVertex.vertexClient) return globalForVertex.vertexClient;

  const project = vertexProject();
  if (!project) {
    throw new Error("Missing GOOGLE_CLOUD_PROJECT");
  }

  const credentials = inlineCredentials();

  return new GoogleGenAI({
    vertexai: true,
    project,
    location: VERTEX_LOCATION,
    googleAuthOptions: {
      scopes: ["https://www.googleapis.com/auth/cloud-platform"],
      ...(credentials ? { credentials } : {}),
    },
  });
}
