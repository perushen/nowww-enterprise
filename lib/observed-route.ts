import { NextResponse } from "next/server";
import { getErrorReason, logEvent, newRequestId } from "@/lib/observability";

/**
 * Wrap a route so that it says what happened, and says it once.
 *
 * Three things this buys, all of which were missing:
 *
 * - **A thread.** Every response carries `x-request-id`, and every failure
 *   carries the same value as `reference` in the body. A customer reading an
 *   error on a phone can quote six characters and an operator can find the line.
 *
 * - **A failure that is not silent.** An unhandled throw in a route handler
 *   currently becomes a framework 500 with nothing written down. Here it becomes
 *   one `error` line with the reason, and a response that tells the caller
 *   nothing it should not know: the message goes to the log, the reference goes
 *   to the person.
 *
 * - **Duration.** Slow is how most pilot problems present — a Mapbox call that
 *   takes nine seconds looks like a broken button, not a slow one.
 *
 * Deliberately opt-in per route rather than applied globally. Middleware runs in
 * the Edge runtime and cannot share an async context with a Node route handler,
 * so a global wrapper would mean touching every handler anyway; doing that in
 * one pass, untested, across sixty routes is how a release breaks. Routes are
 * adopted where the value is highest and the list grows.
 */
/**
 * The request id is handed to the handler rather than left on the request.
 *
 * A handler that wants to log its own line needs the same id the wrapper is
 * using, or the log says one thing and the reference shown to the customer says
 * another. Reading it back off `req.headers` does not work: Next's request
 * headers are read-only, so the id could only ever be the one the CALLER chose
 * to send, which is usually none at all -- three handlers were logging
 * `requestId: "unknown"` for exactly that reason. TypeScript allows a function
 * to ignore trailing parameters, so every existing handler is unaffected.
 */
type Handler<C> = (req: Request, context: C, requestId: string) => Promise<Response> | Response;

/**
 * Next's dynamic route validator requires a concrete context, not a union with
 * undefined. Static handlers infer unknown (or do not use a context), so they
 * remain callable with just a Request, including in direct tests.
 */
type ContextArgs<C> = undefined extends C ? [context?: C] : [context: C];

export function observed<C = unknown>(
  route: string,
  handler: Handler<C>,
): (req: Request, ...args: ContextArgs<C>) => Promise<Response>;
export function observed<C>(
  route: string,
  handler: Handler<C>,
): (req: Request, context?: C) => Promise<Response> {
  return async (req: Request, context?: C): Promise<Response> => {
    const requestId = newRequestId(req.headers.get("x-request-id"));
    const started = Date.now();
    const method = req.method;

    try {
      const response = await handler(req, context as C, requestId);
      // Headers on a NextResponse are mutable; a plain Response's may not be,
      // so fall back to a copy rather than throwing inside the observer.
      try {
        response.headers.set("x-request-id", requestId);
      } catch {
        // A frozen header set is not worth failing a good response over.
      }
      logEvent(response.status >= 500 ? "error" : response.status >= 400 ? "warn" : "info", "request", {
        requestId,
        route,
        method,
        status: response.status,
        ms: Date.now() - started,
      });
      return response;
    } catch (err) {
      logEvent("error", "request_failed", {
        requestId,
        route,
        method,
        status: 500,
        ms: Date.now() - started,
        reason: getErrorReason(err),
      });
      // The reason stays in the log. The caller gets a reference and nothing
      // that describes the internals of a failure they cannot act on.
      return NextResponse.json(
        { error: "Something went wrong on our side. Quote this reference if you contact support.", reference: requestId },
        { status: 500, headers: { "x-request-id": requestId } },
      );
    }
  };
}
