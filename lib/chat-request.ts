/** Bound chat writes before JSON parsing, including bodies without a length. */
const MAX_BYTES = 16 * 1024;
export class ChatRequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export async function readChatRequest(req: Request, fields: readonly string[]): Promise<Record<string, unknown>> {
  if (Number(req.headers.get("content-length")) > MAX_BYTES) throw new ChatRequestError("This chat request is too large.", 413);
  const reader = req.body?.getReader();
  if (!reader) throw new ChatRequestError("Send a JSON object.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new ChatRequestError("This chat request is too large.", 413);
      }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new ChatRequestError("Send valid JSON."); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ChatRequestError("Send a JSON object.");
  if (Object.keys(value).some(key => !fields.includes(key))) throw new ChatRequestError("This chat request contains an unsupported field.");
  return value as Record<string, unknown>;
}
