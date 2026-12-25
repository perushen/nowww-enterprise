import { MAX_PRODUCT_IMAGE_BYTES } from "./product-images";

/**
 * Merchant readiness is a read-only evidence check, not an image decoder.
 * Verify the complete, size-bounded container matches the issued extension
 * and MIME; still require the operator to inspect a real storefront photo.
 */
type PhotoType = "image/jpeg" | "image/png" | "image/webp";
const BY_EXTENSION: Readonly<Record<string, PhotoType>> = {
  jpg: "image/jpeg", png: "image/png", webp: "image/webp",
};

function plausiblePng(bytes: Buffer): boolean {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(signature)) return false;
  let i = 8, imageData = false;
  while (i + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(i);
    const type = bytes.toString("latin1", i + 4, i + 8);
    const data = i + 8, next = data + length + 4; // include chunk CRC bytes
    if (next > bytes.length || !/^[A-Za-z]{4}$/.test(type)) return false;
    if (i === 8) {
      if (type !== "IHDR" || length !== 13 || bytes.readUInt32BE(data) === 0 || bytes.readUInt32BE(data + 4) === 0) return false;
    } else if (type === "IHDR") return false;
    if (type === "IDAT" && length > 0) imageData = true;
    if (type === "IEND") return length === 0 && imageData && next === bytes.length;
    i = next;
  }
  return false;
}

function plausibleJpeg(bytes: Buffer): boolean {
  if (bytes.length < 16 || bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
      bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return false;
  let i = 2, frame = false;
  while (i < bytes.length - 2) {
    if (bytes[i++] !== 0xff) return false;
    while (i < bytes.length && bytes[i] === 0xff) i++;
    const marker = bytes[i++];
    if (marker === undefined || marker === 0x00 || marker === 0xd8 || marker === 0xd9 ||
        marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || i + 2 > bytes.length - 2) return false;
    const length = bytes.readUInt16BE(i), end = i + length;
    if (length < 2 || end > bytes.length - 2) return false;
    const sof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (sof) {
      if (length < 11 || bytes.readUInt16BE(i + 3) === 0 || bytes.readUInt16BE(i + 5) === 0 ||
          bytes[i + 7] === 0 || length !== 8 + 3 * bytes[i + 7]) return false;
      frame = true;
    }
    // First scan with a plausible frame and nonempty scan data. We are not
    // decompressing entropy-coded scans or verifying visual correctness.
    if (marker === 0xda) return frame && length >= 8 && bytes[i + 2] > 0 &&
      length === 6 + 2 * bytes[i + 2] && end < bytes.length - 2;
    i = end;
  }
  return false;
}

function plausibleWebp(bytes: Buffer): boolean {
  if (bytes.length < 20 || bytes.toString("latin1", 0, 4) !== "RIFF" ||
      bytes.toString("latin1", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
  let i = 12, seenImage = false;
  while (i + 8 <= bytes.length) {
    const tag = bytes.toString("latin1", i, i + 4), length = bytes.readUInt32LE(i + 4), data = i + 8;
    const next = data + length + (length % 2);
    if (next > bytes.length) return false;
    if (tag === "VP8 " || tag === "VP8L") {
      if (seenImage) return false;
      if (tag === "VP8 ") {
        if (length <= 10 || (bytes[data] & 1) !== 0 || bytes[data + 3] !== 0x9d || bytes[data + 4] !== 0x01 ||
          bytes[data + 5] !== 0x2a || (bytes.readUInt16LE(data + 6) & 0x3fff) === 0 ||
          (bytes.readUInt16LE(data + 8) & 0x3fff) === 0) return false;
      } else if (length <= 5 || bytes[data] !== 0x2f || (bytes.readUInt32LE(data + 1) >>> 29) !== 0) return false;
      seenImage = true;
    }
    // Product uploads are static, never an animated container posing as a photo.
    if (tag === "ANIM" || tag === "ANMF") return false;
    i = next;
  }
  return seenImage && i === bytes.length;
}

export async function servedProductPhoto(response: Response, url: URL): Promise<boolean> {
  const extension = /\.([a-z]+)$/.exec(url.pathname)?.[1];
  const expected = extension ? BY_EXTENSION[extension] : undefined;
  const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const encoded = response.headers.get("content-encoding")?.trim().toLowerCase();
  const rawLength = response.headers.get("content-length");
  const length = rawLength === null ? null : /^\d+$/.test(rawLength) ? Number(rawLength) : NaN;
  const reader = response.body?.getReader();
  if (!reader) return false;
  let complete = false;
  try {
    if (response.status !== 200 || response.redirected || !expected || mime !== expected ||
      (encoded && encoded !== "identity") ||
      (length !== null && (!Number.isSafeInteger(length) || length < 1 || length > MAX_PRODUCT_IMAGE_BYTES))) return false;
    // A fixed bounded buffer also prevents millions of tiny chunks from
    // growing an unbounded array of chunk objects.
    const bytes = Buffer.alloc(length ?? MAX_PRODUCT_IMAGE_BYTES);
    let count = 0;
    for (;;) {
      const {value, done} = await reader.read();
      if (done) { complete = true; break; }
      if (!value?.byteLength) continue;
      if (value.byteLength > bytes.length - count) return false;
      bytes.set(value, count);
      count += value.byteLength;
    }
    if (count === 0 || (length !== null && count !== length)) return false;
    const received = bytes.subarray(0, count);
    return expected === "image/png" ? plausiblePng(received) :
      expected === "image/jpeg" ? plausibleJpeg(received) : plausibleWebp(received);
  } catch { return false; }
  finally {
    if (!complete) {
      try { await reader.cancel(); } catch { /* do not leak storage error details */ }
    }
    reader.releaseLock();
  }
}
