"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useSession, type DeliveryPoint } from "@/lib/store";
import type { ExploreMerchant } from "@/lib/explore/match";

/**
 * What Explore can offer at the delivery address, loaded once per address.
 *
 * Every merchant that delivers there arrives with its whole shelf, so category
 * pages, cross-store product search and mission availability are all worked out
 * in the browser from one list rather than a request per keystroke. At the
 * pilot's size that is a few hundred products. When it is many thousands, this
 * is the seam where search moves to the server.
 */

const noSubscription = () => () => {};
const onClient = () => true;
const onServer = () => false;

type Loaded = { key: string; merchants: ExploreMerchant[]; error: string };

export function useExploreData() {
  // The address lives in browser storage the server cannot read, so nothing is
  // decided until the browser is running. Otherwise the first paint would ask
  // for an address the customer has already given.
  const hydrated = useSyncExternalStore(noSubscription, onClient, onServer);
  const place = useSession((s) => s.location);
  const setProfile = useSession((s) => s.setProfile);
  const [browseAll, setBrowseAll] = useState(false);
  const [changing, setChanging] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  const needsPlace = hydrated && !place && !browseAll;
  const located = Boolean(place) && !browseAll;
  const url =
    !hydrated || needsPlace
      ? ""
      : "/api/vendors/catalog?take=60&shelf=full" + (place && located ? "&lat=" + place.lat + "&lng=" + place.lng : "");
  const key = url + "#" + attempt;

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const requestKey = url + "#" + attempt;
    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("unavailable");
        return res.json();
      })
      .then((data) => {
        const list: ExploreMerchant[] = Array.isArray(data.merchants) ? data.merchants : [];
        // Cannabis is never offered through Explore, whatever a merchant lists.
        const merchants = list
          .filter((m) => !/cannabis/i.test(m.businessName))
          .map((m) => ({ ...m, products: m.products.filter((p) => !/cannabis/i.test(p.name + " " + (p.category ?? ""))) }));
        setLoaded({ key: requestKey, merchants, error: "" });
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setLoaded({ key: requestKey, merchants: [], error: "We couldn’t load what’s near you. Please try again in a moment." });
        }
      });
    return () => controller.abort();
  }, [url, attempt]);

  const current = loaded && loaded.key === key ? loaded : null;

  const pick = useCallback(
    (next: DeliveryPoint) => {
      setBrowseAll(false);
      setChanging(false);
      setProfile({ location: next });
    },
    [setProfile],
  );

  return {
    hydrated,
    place,
    browseAll,
    changing,
    needsPlace,
    located,
    loading: !hydrated || (Boolean(url) && !current),
    merchants: current?.merchants ?? [],
    error: current?.error ?? "",
    pick,
    setChanging,
    browseEverything: () => {
      setBrowseAll(true);
      setChanging(false);
    },
    nearMe: () => setBrowseAll(false),
    retry: () => setAttempt((a) => a + 1),
  };
}

export type ExploreData = ReturnType<typeof useExploreData>;
