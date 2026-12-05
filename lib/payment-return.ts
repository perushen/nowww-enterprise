/**
 * What the customer is told when they come back from paying.
 *
 * This is the one screen where a wrong answer costs money. The customer has
 * just paid on the provider's page and been sent back, often on a phone whose
 * signal has dropped. Before this module the page folded every failure into
 * "Payment not confirmed ... before making another payment": a lost connection
 * read the same as a payment that did not happen, and the natural response to
 * that is to pay again.
 *
 * So a failure to *ask* is kept apart from an answer. `offline` means nothing
 * is known yet and the page will ask again; only a response from NOWWW may
 * produce `paid`, `pending`, `failed` or `unverified`.
 *
 * `failed` is kept apart from `pending` for the opposite reason: when the
 * provider has said the attempt failed or was abandoned, "check before trying
 * again" leaves the customer waiting for money that is never coming. Paying
 * again from the order reuses the attempt's own Paystack checkout and
 * reference (createPaystackCheckout), so it cannot charge twice.
 *
 * Asking again is safe. The Paystack and Stripe checks verify with the
 * provider and settle idempotently -- the webhook runs the same path -- and
 * the booking read changes nothing.
 */

export type PaymentReturn =
  | { status: "checking" }
  | { status: "paid" | "pending" | "failed"; id?: string; testMode: boolean }
  | { status: "cancelled"; id?: string; testMode: boolean; paymentObserved: boolean }
  | { status: "unverified" }
  | { status: "offline" };

export type ReturnParams = {
  reference: string | null;
  sessionId: string | null;
  bookingId: string | null;
};

/** Paystack appends `reference` (and the older `trxref`) to our callback URL. */
export function returnParams(params: URLSearchParams): ReturnParams {
  return {
    reference: params.get("provider") === "paystack" ? params.get("reference") || params.get("trxref") : null,
    sessionId: params.get("session_id"),
    bookingId: params.get("booking_id"),
  };
}

export function paymentCheckUrl({ reference, sessionId, bookingId }: ReturnParams): string | null {
  if (reference) return `/api/checkout/paystack/confirm?reference=${encodeURIComponent(reference)}`;
  if (sessionId) return `/api/checkout/confirm?session_id=${encodeURIComponent(sessionId)}`;
  if (bookingId) return `/api/bookings/${encodeURIComponent(bookingId)}`;
  return null;
}

type Fetcher = (url: string) => Promise<Response>;

/** The fields read from the three routes' answers, and nothing else. */
type CheckBody = {
  paymentStatus?: unknown;
  testMode?: unknown;
  bookingId?: unknown;
  bookingStatus?: unknown;
  booking?: { id?: unknown; status?: unknown; paymentStatus?: unknown; aiAgentLog?: { testMode?: unknown } | null } | null;
};

export async function checkPayment(params: ReturnParams, fetcher: Fetcher): Promise<PaymentReturn> {
  const url = paymentCheckUrl(params);
  if (!url) return { status: "unverified" };

  let res: Response;
  try {
    res = await fetcher(url);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return { status: "offline" };
  }

  let data: CheckBody | null;
  try {
    data = await res.json();
  } catch (err) {
    // A body that is not JSON is an answer (a proxy's error page, say). A body
    // cut off by the connection dropping is not one.
    return err instanceof SyntaxError ? { status: "unverified" } : { status: "offline" };
  }
  if (!res.ok || !data || typeof data !== "object") return { status: "unverified" };

  const fromProvider = Boolean(params.reference || params.sessionId);
  const state = fromProvider ? data.paymentStatus : data.booking?.paymentStatus;
  const paid = state === (fromProvider ? "paid" : "PAID");
  const failed = state === (fromProvider ? "failed" : "FAILED");
  const pending = fromProvider
    ? state === "pending" || (!params.reference && state === "unpaid")
    : state === "PENDING" || state === "UNPAID";
  const id = data.bookingId || data.booking?.id;
  const details = {
    ...(typeof id === "string" ? { id } : {}),
    testMode: fromProvider ? data.testMode === true : data.booking?.aiAgentLog?.testMode === true,
  };
  const cancelled = (fromProvider ? data.bookingStatus : data.booking?.status) === "CANCELLED";
  if (cancelled) return { status: "cancelled", paymentObserved: paid, ...details };
  // A successful transport with an unfamiliar or wrong-shaped body is not
  // evidence that an attempt is pending. Leave the customer in a safe state.
  if (!paid && !failed && !pending) return { status: "unverified" };
  return { status: paid ? "paid" : failed ? "failed" : "pending", ...details };
}
