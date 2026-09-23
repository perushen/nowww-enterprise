/**
 * Re-encode a photo in the browser before it is uploaded anywhere.
 *
 * Drawing the image onto a canvas and encoding the canvas keeps the pixels and
 * nothing else. That is the point:
 *
 * - The location a phone camera writes into a photo is gone. A merchant who
 *   photographs stock at home would otherwise publish their home's coordinates
 *   to every customer -- a POPIA problem nobody would notice.
 * - A 4MB camera photo becomes a ~200KB image at most `maxEdge` pixels on its
 *   long side, which is what a customer on mobile data should be downloading.
 * - HEIC, which browsers cannot display, comes out as WebP or JPEG.
 *
 * Proved in a real Chromium on 22 September against a JPEG carrying an EXIF
 * block (orientation 6, and a marker string where GPS would sit): 8,694 bytes
 * in, 2,006 bytes of WebP out, 1600x800 rotated upright to 600x1200, with no
 * EXIF segment and no marker left in it.
 * The commit that added this file records the run.
 */
export async function reencodeForUpload(file: Blob, maxEdge = 1200): Promise<Blob> {
  // `from-image` asks for the camera's orientation to be applied before the
  // metadata carrying it is discarded, so a portrait photo does not arrive on
  // its side. Current Chromium applies it even without the option -- measured:
  // `none` gave the same upright result -- so this is for the browsers that
  // honour the option literally, and the outcome is what was verified.
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare photos.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  // WebP where the browser can write it; older Safari silently hands back PNG
  // for an unsupported type, so the result's type is checked, not assumed.
  const webp = await encode("image/webp");
  if (webp && webp.type === "image/webp") return webp;
  const jpeg = await encode("image/jpeg");
  if (!jpeg) throw new Error("This photo could not be prepared.");
  return jpeg;
}
