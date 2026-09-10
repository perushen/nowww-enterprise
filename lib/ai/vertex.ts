import { GoogleGenAI } from "@google/genai";
import { ExternalAccountClient } from "google-auth-library";
import { getVercelOidcToken, getVercelOidcTokenSync } from "@vercel/functions/oidc";

/**
 * Google Cloud Vertex AI, authenticated with Application Default Credentials.
 * Server-side only — never import this into client components.
 *
 * ADC is resolved by google-auth-library in its usual order: an explicit
 * credentials file, a developer's gcloud login, or the metadata server on a
 * Google runtime.
 *
 * On Vercel there is none of those, and rather than paste a service account key
 * into an environment variable we federate. Vercel already mints a signed OIDC
 * token for each deployment; Google is configured to trust that issuer and
 * exchange the token for a short-lived credential. So there is no long-lived
 * secret anywhere in this path — nothing to leak, nothing to rotate, and
 * nothing a leaked environment dump would still be valid for tomorrow.
 *
 * An inline service account key is still honoured if one is set, because some
 * host without OIDC may need it, but it is the fallback rather than the plan.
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
export function credentialSource(): "workload-identity-federation" | "inline-service-account" | "credentials-file" | "ambient-adc" | "none" {
  if (federatedClient()) return "workload-identity-federation";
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

/** True when a deployment can authenticate without any stored secret. */
export function federationReady() {
  return credentialSource() === "workload-identity-federation";
}

/**
 * The federated client, when the host gives us an OIDC token to exchange.
 *
 * Returns null when there is no token or the federation is not configured, so
 * the caller falls back to whatever ADC can find.
 */
function vercelOidcToken(): string | null {
  // Vercel does not always expose this as a plain variable — the first attempt
  // at federation failed for exactly that reason, falling through to ADC and
  // logging "could not load the default credentials". The helper reads it
  // wherever the runtime actually put it; the variable is the fallback.
  try {
    const token = getVercelOidcTokenSync();
    if (token) return token;
  } catch {
    /* Not running on Vercel, or no token issued for this deployment. */
  }
  return process.env.VERCEL_OIDC_TOKEN?.trim() || null;
}

function federatedClient() {
  const audience = process.env.GOOGLE_WORKLOAD_IDENTITY_AUDIENCE?.trim();
  const serviceAccount = process.env.GOOGLE_IMPERSONATE_SERVICE_ACCOUNT?.trim();
  const token = vercelOidcToken();
  if (!audience || !serviceAccount || !token) return null;

  return ExternalAccountClient.fromJSON({
    type: "external_account",
    audience,
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    token_url: "https://sts.googleapis.com/v1/token",
    service_account_impersonation_url:
      "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" + serviceAccount + ":generateAccessToken",
    subject_token_supplier: {
      // Read at call time, not at module load: the token is refreshed while the
      // function is warm, and a cached copy would expire in place.
      getSubjectToken: async () => (await getVercelOidcToken().catch(() => null)) ?? vercelOidcToken() ?? "",
    },
  });
}

export function getVertexClient(): GoogleGenAI {
  if (globalForVertex.vertexClient) return globalForVertex.vertexClient;

  const project = vertexProject();
  if (!project) {
    throw new Error("Missing GOOGLE_CLOUD_PROJECT");
  }

  const federated = federatedClient();
  const credentials = federated ? undefined : inlineCredentials();

  return new GoogleGenAI({
    vertexai: true,
    project,
    location: VERTEX_LOCATION,
    googleAuthOptions: {
      scopes: ["https://www.googleapis.com/auth/cloud-platform"],
      ...(federated ? { authClient: federated } : {}),
      ...(credentials ? { credentials } : {}),
    },
  });
}
