/** Bound bytes before JSON parsing, including chunked requests without a length. */
export const NOAH_REQUEST_BYTES = 64 * 1024;
export class NoahRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export async function readNoahRequest(req: Request): Promise<Record<string, unknown>> {
  const length = Number(req.headers.get("content-length"));
  if (length > NOAH_REQUEST_BYTES) throw new NoahRequestError("This conversation request is too large.", 413);
  const reader = req.body?.getReader();
  if (!reader) throw new NoahRequestError("Send a JSON object.", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > NOAH_REQUEST_BYTES) {
        await reader.cancel();
        throw new NoahRequestError("This conversation request is too large.", 413);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new NoahRequestError("Send valid JSON.", 400); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new NoahRequestError("Send a JSON object.", 400);
  // Task, research adapters, role and action authorization are server-owned.
  const allowed = new Set(["message", "history", "conversation", "location", "area"]);
  if (Object.keys(parsed).some(key => !allowed.has(key))) throw new NoahRequestError("This conversation contains an unsupported field.", 400);
  return parsed as Record<string, unknown>;
}
