"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useSession, type DeliveryPoint } from "@/lib/store";
import type { ExploreMerchant } from "@/lib/explore/match";

// Keep an explicit browse-without-address choice across Explore routes and
// reloads. It contains no address or personal data and expires with the tab.
const BROWSE_KEY = "nowww.explore.browse-all";
const BROWSE_EVENT = "nowww:explore-browse";
let browseFallback = false;
const browseSnapshot = () => {
  try { return window.sessionStorage.getItem(BROWSE_KEY) === "true"; }
  catch { return browseFallback; }
};
function subscribeBrowse(listener: () => void) {
  window.addEventListener(BROWSE_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(BROWSE_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
function setBrowseAll(value: boolean) {
  browseFallback = value;
  try {
    if (value) window.sessionStorage.setItem(BROWSE_KEY, "true");
    else window.sessionStorage.removeItem(BROWSE_KEY);
  } catch { /* Browsing still works when storage is unavailable. */ }
  window.dispatchEvent(new Event(BROWSE_EVENT));
}

const noSubscription = () => () => {};
const onClient = () => true;
const onServer = () => false;
type Loaded = { key: string; merchants: ExploreMerchant[]; error: string };
type Cached = { merchants: ExploreMerchant[]; at: number };
const catalogueCache = new Map<string, Cached>();
const FRESH_MS = 30_000;
const EMPTY_MERCHANTS: ExploreMerchant[] = [];

/** A small, address-scoped catalogue cache smooths navigation, never checkout. */
export function useExploreData() {
  const hydrated = useSyncExternalStore(noSubscription, onClient, onServer);
  const place = useSession((s) => s.location);
  const setProfile = useSession((s) => s.setProfile);
  const browseAll = useSyncExternalStore(subscribeBrowse, browseSnapshot, onServer);
  const [changing, setChanging] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const needsPlace = hydrated && !place && !browseAll;
  const located = Boolean(place) && !browseAll;
  const url = !hydrated || needsPlace ? "" : "/api/vendors/catalog?take=60&shelf=full" +
    (place && located ? "&lat=" + place.lat + "&lng=" + place.lng : "");
  const key = url + "#" + attempt;

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const requestKey = url + "#" + attempt;
    const cached = catalogueCache.get(url);
    const request = cached && Date.now() - cached.at < FRESH_MS
      ? Promise.resolve(cached.merchants)
      : fetch(url, { signal: controller.signal, cache: "no-store" })
        .then(async (res) => {
          if (!res.ok) throw new Error("unavailable");
          const data = await res.json();
          if (!Array.isArray(data.merchants)) throw new Error("invalid catalogue");
          const list: ExploreMerchant[] = data.merchants;
          const merchants = list
            .filter((m) => !/cannabis/i.test(m.businessName))
            .map((m) => ({ ...m, products: m.products.filter((p) => !/cannabis/i.test(p.name + " " + (p.category ?? ""))) }));
          if (!controller.signal.aborted) {
            catalogueCache.set(url, { merchants, at: Date.now() });
            if (catalogueCache.size > 6) catalogueCache.delete(catalogueCache.keys().next().value!);
          }
          return merchants;
        });
    request.then((merchants) => {
      if (!controller.signal.aborted) setLoaded({ key: requestKey, merchants, error: "" });
    }).catch(() => {
      if (!controller.signal.aborted) setLoaded({ key: requestKey, merchants: [], error: "We couldn’t load what’s near you. Please try again in a moment." });
    });
    return () => controller.abort();
  }, [url, attempt]);

  useEffect(() => {
    if (!url) return;
    // Coming back from checkout or a sleeping tab must not keep old stock forever.
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const cached = catalogueCache.get(url);
      if (!cached || Date.now() - cached.at >= FRESH_MS) setAttempt((a) => a + 1);
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [url]);

  const current = loaded && loaded.key === key ? loaded : null;
  const pick = useCallback((next: DeliveryPoint) => {
    setBrowseAll(false);
    setChanging(false);
    setProfile({ location: next });
  }, [setProfile]);

  return {
    hydrated, place, browseAll, changing, needsPlace, located,
    loading: !hydrated || (Boolean(url) && !current),
    merchants: current?.merchants ?? EMPTY_MERCHANTS,
    error: current?.error ?? "",
    pick, setChanging,
    browseEverything: () => { setBrowseAll(true); setChanging(false); },
    nearMe: () => setBrowseAll(false),
    retry: () => { catalogueCache.delete(url); setAttempt((a) => a + 1); },
  };
}

export type ExploreData = ReturnType<typeof useExploreData>;
