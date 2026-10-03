/**
 * Where a notification leads, in the app.
 *
 * Two steps. `notificationHref` is the website's rule
 * (notificationHref in components/site/notification-bell.tsx), restated here
 * because the app cannot import from outside mobile/: it picks the website
 * path a notification belongs to, by its type and the reader's role.
 * `appRoute` then turns that website path into the app screen that does the
 * same job, or null when the app has no such screen.
 *
 * The case that made this necessary is MERCHANT_*. Those name what a store did
 * ("preparing", "ready", "late"), and both the store and its customer are told.
 * The store goes to its console; the customer goes to their order, never to a
 * store console they do not have.
 *
 * No imports, so tests/mobile-notification-route.mts can run it under Node.
 */

export type AppNotification = { type: string; data?: unknown };

/** The website's path for a notification, by the same rule as its bell. */
export function notificationHref(n: AppNotification, role: string | null | undefined): string {
  const data =
    n.data && typeof n.data === "object"
      ? (n.data as { bookingId?: string; href?: string })
      : {};
  if (typeof data.href === "string" && data.href.startsWith("/admin")) return data.href;
  const bookingId = data.bookingId || "";
  let href = data.href || (bookingId ? `/track/${bookingId}` : "");
  if (!href) {
    if (role === "DRIVER") href = "/driver";
    else if (role === "VENDOR") href = "/merchant";
    else href = "/orders";
  }
  if (
    n.type === "JOB_REQUEST" ||
    n.type === "JOB_ACCEPTED" ||
    n.type === "JOB_PAID" ||
    n.type === "JOB_CANCELLED" ||
    n.type === "JOB_COMPLETED"
  ) {
    href = "/driver";
  } else if (n.type === "ORDER_PLACED" || n.type === "ORDER_PAID") {
    href = "/merchant";
  } else if (n.type.startsWith("MERCHANT_")) {
    href = role === "VENDOR" || !data.href ? "/merchant" : data.href;
  }
  return href;
}

/** An expo-router destination: a path, and the params that screen reads. */
export type AppRoute = {
  pathname: "/track" | "/orders" | "/merchant" | "/driver" | "/chat" | "/messages" | "/rewards" | "/support";
  params?: Record<string, string>;
};

/**
 * The app screen for a website path. A customer's order update often carries
 * the booking id beside a plain "/orders" link, so when one is known the
 * customer is taken to that order rather than to the list.
 */
export function appRoute(href: string, bookingId?: string | null): AppRoute | null {
  const path = href.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const track = path.match(/^\/track\/([^/]+)$/);
  if (track) return { pathname: "/track", params: { id: decodeURIComponent(track[1]) } };
  if (path === "/orders") return bookingId ? { pathname: "/track", params: { id: bookingId } } : { pathname: "/orders" };
  if (path === "/merchant" || path.startsWith("/merchant/")) return { pathname: "/merchant" };
  if (path === "/driver" || path.startsWith("/driver/")) return { pathname: "/driver" };
  const chat = path.match(/^\/(?:messages|chat)\/([^/]+)$/);
  if (chat) return { pathname: "/chat", params: { id: decodeURIComponent(chat[1]) } };
  if (path === "/messages") return { pathname: "/messages" };
  if (path === "/rewards") return { pathname: "/rewards" };
  if (path === "/support") return { pathname: "/support" };
  // Operator pages, and anything else the app has no screen for.
  return null;
}

/** Both steps: the app screen a notification opens for this reader. */
export function notificationRoute(n: AppNotification, role: string | null | undefined): AppRoute | null {
  const href = notificationHref(n, role);
  const data = n.data && typeof n.data === "object" ? (n.data as { bookingId?: unknown }) : {};
  const bookingId = typeof data.bookingId === "string" ? data.bookingId : null;
  // The store's console is the destination for a store, whatever booking the
  // notification names: the console is where its orders are handled.
  return appRoute(href, href === "/orders" ? bookingId : null);
}
