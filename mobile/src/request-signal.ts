/** Keep the request timeout while also honouring a screen's cancellation. */
export function requestSignal(caller?: AbortSignal | null, timeoutMs = 15_000) {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const dispose = () => {
    clearTimeout(timeout);
    caller?.removeEventListener("abort", abort);
  };
  const abort = () => { controller.abort(); dispose(); };
  if (caller?.aborted) abort();
  else {
    caller?.addEventListener("abort", abort, { once: true });
    timeout = setTimeout(abort, timeoutMs);
  }
  return {
    signal: controller.signal,
    cancel: abort,
    dispose,
  };
}

export function throwIfCancelled(signal?: AbortSignal | null) {
  if (!signal?.aborted) return;
  const error = new Error("Request cancelled");
  error.name = "AbortError";
  throw error;
}

/** Auth/storage awaits share the HTTP deadline; their eventual result is ignored. */
export function awaitWithSignal<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      const error = new Error("Request cancelled");
      error.name = "AbortError";
      reject(error);
    };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
