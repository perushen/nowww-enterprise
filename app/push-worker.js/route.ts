export const dynamic = "force-dynamic";

/**
 * The push service worker.
 *
 * Separate from /sw.js and /service-worker.js, which are deliberate tombstones
 * that unregister themselves to clear caches from an earlier hosted frontend.
 * This one stays registered.
 *
 * Pushes carry no payload — see lib/push/vapid.ts. The worker is woken, then
 * fetches the notification over the session the browser already holds, so the
 * content never passes through a third-party push service.
 */
const worker = `
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (event) {
  event.waitUntil((async function () {
    var title = 'nowww';
    var body = 'You have a new update.';
    var href = '/orders';
    try {
      // The push is only a wake-up. The content comes from our own API.
      var res = await fetch('/api/notifications?take=1', { cache: 'no-store', credentials: 'include' });
      if (res.ok) {
        var data = await res.json();
        var latest = (data.notifications || [])[0];
        if (latest) {
          // Notification titles may contain names or support references. Keep
          // the lock screen generic; details belong in the signed-in inbox.
          body = 'Open nowww to review your update.';
          if (latest.data && latest.data.href) href = latest.data.href;
        }
      }
    } catch (e) {
      // Offline or signed out: still show something rather than nothing.
    }
    await self.registration.showNotification(title, {
      body: body,
      icon: '/nowww-icon.png',
      badge: '/nowww-icon.png',
      data: { href: href },
      // Collapse repeats so a burst of lifecycle updates is one entry.
      tag: 'nowww-update',
      renotify: true,
    });
  })());
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var href = (event.notification.data && event.notification.data.href) || '/orders';
  try { var target = new URL(href, self.location.origin); href = target.origin === self.location.origin ? target.href : '/orders'; } catch (e) { href = '/orders'; }
  event.waitUntil((async function () {
    var windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (var i = 0; i < windows.length; i++) {
      if ('focus' in windows[i]) { await windows[i].focus(); await windows[i].navigate(href); return; }
    }
    if (self.clients.openWindow) await self.clients.openWindow(href);
  })());
});

// The browser can retire a subscription on its own; re-register so the device
// does not silently stop receiving anything.
self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil((async function () {
    try {
      var subscription = event.newSubscription;
      if (!subscription) return;
      await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ token: subscription.endpoint, platform: 'WEB', audience: 'web' }),
      });
    } catch (e) {}
  })());
});
`;

export function GET() {
  return new Response(worker, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "Service-Worker-Allowed": "/",
    },
  });
}
