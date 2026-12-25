import { API_BASE } from "./api-base";
import { accessToken, currentSession, supabase } from "./session";
import { awaitWithSignal, requestSignal, throwIfCancelled } from "./request-signal";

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
  constructor(public status: number, message: string, public readonly code?: string, public readonly direct=false) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * The anonymous half: browsing shops, asking Noah, registering. `fetch` with
 * the same two protections `request` has always given the signed-in half.
 *
 * Before this, a dropped connection reached the screen as the browser's own
 * words -- the feed showed a customer "Failed to fetch", and on a phone the
 * native text is "Network request failed". Found by pointing the app at a
 * closed port on purpose, which is what CI now does so that no screen's test
 * depends on production answering.
 *
 * The message depends on the method. A GET changed nothing, so trying again is
 * always safe. Anything else may have reached the server before the reply was
 * lost, so the person is told to check rather than told it was not sent --
 * "not sent" is a guess, and a wrong one duplicates whatever they did.
 */
export async function publicFetch(path: string, init: RequestInit = {}): Promise<Response> {
  throwIfCancelled(init.signal);
  const cancellation = requestSignal(init.signal);
  try {
    // The returned Response still needs its body read. Keep the deadline
    // alive after headers, as AbortSignal.timeout did before composition.
    return await fetch(`${API_BASE}${path}`, { ...init, signal: cancellation.signal });
  } catch {
    cancellation.dispose();
    throwIfCancelled(init.signal);
    throw new ApiError(0, connectionLost(init.method));
  }
}

/** The words for a request that got no answer, by whether it could have changed anything. */
function connectionLost(method: string | undefined) {
  return (method ?? "GET").toUpperCase() === "GET"
    ? "No connection. Check your signal and try again."
    : "Could not reach NOWWW, so we cannot tell whether that went through. Check before trying again.";
}

/**
 * Shared by every authenticated caller in the app, chat included, so there is one
 * place that decides what a missing token, a timeout and a non-2xx body mean.
 */
export async function request<T>(path: string, init: RequestInit = {}, validate?: (response: Response, payload: unknown) => boolean, privateAccount?: {subject: string | null}): Promise<T> {
  throwIfCancelled(init.signal);
  const cancellation = requestSignal(init.signal);
  let changed = false;
  const subject = privateAccount?.subject;
  const subscription = privateAccount && supabase?.auth.onAuthStateChange((_event, session) => {
    if (session?.user.id !== subject) changed = true;
  });
  function assertAccount() {
    if (privateAccount && (changed || !subject)) {
      throw new ApiError(401, "Your account changed. Sign in or refresh before continuing.", "ACCOUNT_CHANGED");
    }
  }
  try {
    assertAccount();
    let token: string | null;
    try {
      if (privateAccount) {
        // Bind the token to the account rendered by the calling screen. A
        // refresh may replace a token, but must not replace the subject.
        let session = await awaitWithSignal(currentSession(), cancellation.signal);
        if (!session || session.user.id !== subject) changed = true;
        assertAccount();
        if (session?.expires_at && session.expires_at * 1000 - Date.now() < 60_000 && supabase) {
          const { data, error } = await awaitWithSignal(supabase.auth.refreshSession(), cancellation.signal);
          session = error ? null : data.session;
          if (!session || session.user.id !== subject) changed = true;
          assertAccount();
        }
        token = session?.access_token ?? null;
      } else {
        token = await awaitWithSignal(accessToken(), cancellation.signal);
      }
    } catch (error) {
      throwIfCancelled(init.signal);
      assertAccount();
      if (error instanceof ApiError) throw error;
      throw new ApiError(0, connectionLost(init.method));
    }
    assertAccount();
    throwIfCancelled(init.signal);
    if (!token) throw new ApiError(401, "Sign in to continue");
    let res: Response;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        ...init,
        ...(privateAccount ? {credentials:"omit" as const, redirect:"error" as const, cache:"no-store" as const} : {}),
        headers: privateAccount ? privateHeaders(init.headers, token) : {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...(init.headers ?? {}),
        },
        // A driver on a moving vehicle drops signal constantly; a request that
        // hangs forever is worse than one that fails and is retried.
        signal: cancellation.signal,
      });
    } catch {
      // The same words as the anonymous half, for the same reason. This said
      // "Your last action was not sent" for everything, so a list refreshing
      // itself in the background told a customer they had done something, and
      // a General's Accept that timed out after reaching the server was
      // reported as never sent.
      throwIfCancelled(init.signal);
      assertAccount();
      throw new ApiError(0, connectionLost(init.method));
    }
    assertAccount();

    let payload: unknown = null;
    try {
      payload = await awaitWithSignal(res.json(), cancellation.signal);
    } catch {
      throwIfCancelled(init.signal);
      assertAccount();
      if (cancellation.signal.aborted) throw new ApiError(0, connectionLost(init.method));
      payload = null;
    }
    throwIfCancelled(init.signal);
    assertAccount();

    if (!res.ok) {
      const message =
        payload && typeof payload === "object" && "error" in payload
          ? String((payload as { error: unknown }).error)
          : `Request failed (${res.status})`;
      const code = payload && typeof payload === "object" && "code" in payload && typeof payload.code === "string" ? payload.code : undefined;
      const direct=!!privateAccount && res.redirected===false && res.url===API_BASE+path && res.headers.get("content-type")?.split(";")[0].trim().toLowerCase()==="application/json" && !!payload && typeof payload==="object" && !Array.isArray(payload);
      throw new ApiError(res.status, message, code,direct);
    }
    if (privateAccount && (res.status !== 200 || res.redirected !== false || res.url !== API_BASE+path
        || res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
        || !payload || typeof payload !== "object" || Array.isArray(payload))) {
      throw new ApiError(502, "Could not verify the response. Refresh before trying again.","UNVERIFIED_RESPONSE");
    }
    if (validate && !validate(res,payload)) throw new ApiError(502, "Could not verify the response. Refresh before trying again.","UNVERIFIED_RESPONSE");
    return payload as T;
  } finally {
    if (subscription) subscription.data.subscription.unsubscribe();
    cancellation.dispose();
  }
}

function privateHeaders(input: HeadersInit | undefined, token: string) {
  const headers = new Headers(input);
  headers.set("Content-Type","application/json");
  headers.set("Authorization",`Bearer ${token}`);
  headers.set("X-NOWWW-Auth-Mode","bearer");
  return headers;
}
