/** Call only from an explicit notification-settings gesture. */
export async function enableBrowserPush(request: (input: string, init?: RequestInit) => Promise<Response>): Promise<string> {
  if (!window.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return "Push is unavailable in this browser. Your in-app alerts remain available.";
  }
  // Request directly during the gesture, before network calls lose activation.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return "Push is not enabled. You can still read alerts here.";
  const response = await request("/api/devices");
  if (!response.ok) throw new Error("Sign in again to enable notifications.");
  const config = await response.json();
  if (!config.webPush?.configured || !config.webPush.publicKey) {
    return "Push is not configured yet. Your in-app alerts remain available.";
  }
  const registration = await navigator.serviceWorker.register("/push-worker.js", { scope: "/" });
  // Wait for this worker, not a legacy worker at the same scope.
  if (!registration.active) {
    await new Promise<void>((resolve, reject) => {
      const worker = registration.installing || registration.waiting;
      if (!worker) return reject(new Error("Notification worker could not start."));
      const timer = setTimeout(() => { worker.removeEventListener("statechange", changed); reject(new Error("Notification setup timed out. Please retry.")); }, 15000);
      function changed() {
        if (worker!.state === "activated" || worker!.state === "redundant") {
          clearTimeout(timer); worker!.removeEventListener("statechange", changed);
          if (worker!.state === "activated") resolve(); else reject(new Error("Notification worker could not start."));
        }
      }
      worker.addEventListener("statechange", changed); changed();
    });
  }
  const raw = config.webPush.publicKey.replace(/-/g, "+").replace(/_/g, "/");
  const key = Uint8Array.from(atob(raw + "=".repeat((4 - raw.length % 4) % 4)), c => c.charCodeAt(0));
  const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const keys = subscription.toJSON().keys;
  const saved = await request("/api/devices", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ platform: "WEB", token: subscription.endpoint, publicKey: keys?.p256dh, authSecret: keys?.auth }),
  });
  if (!saved.ok) { await subscription.unsubscribe(); throw new Error("Could not save notification settings. Please retry."); }
  return "Push notifications are enabled on this device.";
}

/** Revoke before ending the authenticated session on a shared device. */
export async function disableBrowserPush(request: (input: string, init?: RequestInit) => Promise<Response>) {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  try { await request(`/api/devices?token=${encodeURIComponent(subscription.endpoint)}`, { method: "DELETE" }); }
  finally { await subscription.unsubscribe(); }
}
