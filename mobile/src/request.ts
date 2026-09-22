import { API_BASE } from "./api";
import { accessToken } from "./session";

/**
 * The authenticated half of the API, for every caller that has one.
 *
 * This used to live in driver-api.ts, described there as "shared by every
 * authenticated caller in the app". It was not: the customer half of api.ts
 * called `fetch` directly and sent no token at all, so orders, tracking and
 * checkout were all asking the server as a stranger. Moving it here is what
 * makes that sentence true, and leaves one place that decides what a missing
 * token, a timeout and a non-2xx body mean.
 */

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Shared by every authenticated caller in the app, chat included, so there is one
 * place that decides what a missing token, a timeout and a non-2xx body mean.
 */
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await accessToken();
  if (!token) throw new ApiError(401, "Sign in to continue");

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
      // A driver on a moving vehicle drops signal constantly; a request that
      // hangs forever is worse than one that fails and is retried.
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ApiError(0, "No connection. Your last action was not sent.");
  }

  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload
        ? String((payload as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return payload as T;
}
