import { useCallback, useMemo, useRef } from "react";
import { useFocusEffect } from "expo-router";
import { currentSession, supabase } from "./session";
import { dashboardPoll } from "./dashboard-poll";
import { awaitWithSignal, requestSignal } from "./request-signal";

/** An auth change retires reads before clearing the previous person's panels. */
export function useDashboardPoll(
  read: (signal: AbortSignal, current: () => boolean) => Promise<void>,
  resetAccount: (signedIn: boolean, accountChanged: boolean, accountId: string | null) => void | Promise<void>,
) {
  const identity = useRef<string | null | undefined>(undefined);
  const retirement = useRef<Promise<void>>(Promise.resolve());
  const initializationWork = useRef<Promise<unknown>>(Promise.resolve());
  const poll = useMemo(() => dashboardPoll(read), [read]);
  useFocusEffect(useCallback(() => {
    let cancelled = false;
    let sessionRevision = 0;
    let entered = false;
    const update = (id: string | null) => {
      if (cancelled) return;
      if (!entered || identity.current !== id) {
        const changed = identity.current !== undefined && identity.current !== id;
        poll.stop();
        entered = true;
        identity.current = id;
        retirement.current = Promise.all([retirement.current, resetAccount(Boolean(id), changed, id)]).then(() => undefined);
      }
      const revision = sessionRevision;
      const ready = retirement.current.then(() => {
        if (!cancelled && revision === sessionRevision) return poll.start();
      });
      initializationWork.current = ready;
      void ready.catch(() => { /* Failed retirement leaves actions disabled. */ });
    };
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      sessionRevision++;
      update(session?.user.id ?? null);
    });
    const revision = sessionRevision;
    const initialization = requestSignal();
    void awaitWithSignal(currentSession(), initialization.signal).then((session) => {
      if (!cancelled && revision === sessionRevision) update(session?.user.id ?? null);
    }).catch(() => {
      if (!cancelled && revision === sessionRevision) update(null);
    }).finally(() => initialization.dispose());
    return () => {
      cancelled = true;
      initialization.cancel();
      initialization.dispose();
      subscription?.data.subscription.unsubscribe();
      poll.stop();
    };
  }, [poll, resetAccount]));
  return useMemo(() => ({ ...poll, whenReady: () => initializationWork.current }), [poll]);
}
