// Replacement for common worker URLs used by an earlier hosted frontend.
// No fetch handler: once activated, requests go to the current network deployment.
export function retiredWorker() {
  return new Response(`self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    await Promise.all((await caches.keys()).map(function (key) { return caches.delete(key); }));
    await self.registration.unregister();
    var windows = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    await Promise.all(windows.map(function (client) { return client.navigate(client.url); }));
  })());
});`, {headers:{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-store, max-age=0','Service-Worker-Allowed':'/'}});
}
