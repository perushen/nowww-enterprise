/* NOWWW currently uses network pages, not an offline service worker. */
(async function () {
  var manual = location.pathname === '/refresh';
  try {
    var registrations = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistrations() : [];
    registrations = registrations.filter(function (registration) {
      var worker = registration.active || registration.waiting || registration.installing;
      return !worker || new URL(worker.scriptURL).pathname !== '/push-worker.js';
    });
    var controlled = 'serviceWorker' in navigator && !!navigator.serviceWorker.controller && new URL(navigator.serviceWorker.controller.scriptURL).pathname !== '/push-worker.js';
    if (registrations.length || manual) {
      await Promise.all(registrations.map(function (registration) { return registration.unregister(); }));
      if ('caches' in window) await Promise.all((await caches.keys()).map(function (key) { return caches.delete(key); }));
    }
    if (manual) { location.replace('/?updated=20260908'); return; }
    if (controlled && sessionStorage.getItem('nowww-cache-recovered') !== '20260908') {
      sessionStorage.setItem('nowww-cache-recovered', '20260908');
      location.reload();
    }
  } catch {
    if (manual) document.getElementById('recovery-status').textContent = 'Automatic refresh could not finish. Close this tab and reopen nowww.co.za.';
  }
})();
