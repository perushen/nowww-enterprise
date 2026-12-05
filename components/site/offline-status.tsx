"use client";
import { useSyncExternalStore } from "react";
const subscribe = (listener: () => void) => { window.addEventListener("online", listener); window.addEventListener("offline", listener); return () => { window.removeEventListener("online", listener); window.removeEventListener("offline", listener); }; };
export function OfflineStatus() { const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true); return online ? null : <div className="offline-banner" role="status">You&apos;re offline. Your saved basket is still here. Reconnect to send requests.</div>; }
