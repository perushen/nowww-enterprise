/** Focus-scoped polling. An action cancels older reads before changing data. */
export function dashboardPoll(
  read: (signal: AbortSignal, current: () => boolean) => Promise<void>,
  intervalMs = 10_000,
) {
  let active = false;
  let paused = false;
  let version = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { controller: AbortController; promise: Promise<void> } | null = null;
  let scope = new AbortController();

  function invalidate() {
    version++;
    scope.abort(); scope = new AbortController();
    clearTimeout(timer);
    pending?.controller.abort();
    pending = null;
  }

  function refresh(): Promise<void> {
    if (!active || paused) return Promise.resolve();
    if (pending) return pending.promise;
    clearTimeout(timer);
    const controller = scope;
    const revision = version;
    const current = () => active && revision === version && !controller.signal.aborted;
    const promise = Promise.resolve().then(() => read(controller.signal, current)).finally(() => {
      if (pending?.controller !== controller) return;
      pending = null;
      if (active && !paused) timer = setTimeout(() => void refresh(), intervalMs);
    });
    pending = { controller, promise };
    return promise;
  }

  return {
    start() { if (active) return refresh(); active = true; paused = false; return refresh(); },
    stop() { active = false; paused = false; invalidate(); },
    refresh,
    capture() {
      const revision = version;
      return { signal: scope.signal, current: () => active && revision === version };
    },
    beginAction() {
      if (!active || paused) return null;
      paused = true;
      invalidate();
      return version;
    },
    isCurrent(action: number) { return active && paused && version === action; },
    finishAction(action: number) {
      if (!active || !paused || version !== action) return Promise.resolve();
      paused = false;
      return refresh();
    },
  };
}
