import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";

/**
 * Converts every brand logo in the marketplace to NOWWW's monochrome treatment:
 * white on black.
 *
 * A CSS filter cannot do this, and neither can one fixed rule. Logos come in two
 * shapes, and they need opposite handling:
 *
 *   ink on a coloured box   KFC is white lettering on a red box; Engen is white
 *                           and red on a blue box. The BOX must become black and
 *                           everything that differs from it must become white.
 *   ink with no box         FreshStop and CityFuel are white marks on
 *                           transparency. The ink simply stays white.
 *
 * A first attempt used "darker pixels become whiter" for every coloured logo. It
 * turned KFC's red box white and its white letters black - black on white, the
 * reverse of the brief. So the background is now detected from the logo's own
 * edges rather than assumed.
 *
 * How a pixel's whiteness is decided:
 *   - with a box: how far its lightness is from the box's lightness, so the box
 *     goes to black and marks go to white, and a mid-tone such as Engen's red "e"
 *     survives as grey rather than merging into the white around it;
 *   - without a box: its own lightness if the ink is light, or the inverse if the
 *     ink is dark.
 *
 * Output is pure white with transparency, written to public/logos, so the tile
 * behind it supplies the black.
 *
 * Run with: npx tsx scripts/build-mono-logos.mts
 * Set PREVIEW_DIR to also write each result flattened onto black, for checking by eye.
 */

type Source = {
  file: string;
  url: string;
  /**
   * "dominant": the logo's box is its most common opaque colour anywhere, not
   * only at the edge. KFC's red box is inset from the canvas edge by transparent
   * padding, so edge detection saw no box and inverted the mark.
   */
  box?: "dominant";
};

const CDN = "https://freshsto-cdn.s3.eu-central-1.amazonaws.com/wp-content/uploads";

const SOURCES: Source[] = [
  { file: "freshstop.png", url: CDN + "/2025/08/22074549/FreshStop-Long-Logo_White-768x119.webp" },
  { file: "cityfuel.png", url: "https://cityfuel.co.za/wp-content/uploads/2023/11/CITYFUEL-logo.png" },
  { file: "kfc.png", url: "https://upload.wikimedia.org/wikipedia/commons/f/ff/Kentucky_Fried_Chicken_201x_logo.svg", box: "dominant" },
  { file: "engen.png", url: "https://upload.wikimedia.org/wikipedia/en/9/90/Engen_Petroleum_logo.svg" },
  { file: "grill-to-go.png", url: CDN + "/2025/09/08084111/Grill-To-Go-Logo_Colour-768x466.webp" },
  { file: "crispy-chicken.png", url: CDN + "/2025/09/01100912/Chrispy-Chicken-Logo_Colour-768x466.webp" },
];

/** Long edge of the stored logo. Tiles are at most ~210px wide, so this is ample at 2x. */
const LONG_EDGE = 640;

/** Share of the edge that must be one opaque colour before it counts as a box. */
const BOX_SHARE = 0.35;

async function fetchImage(url: string) {
  const res = await fetch(url, { headers: { "User-Agent": "nowww-logo-build/1.0 (om3gaholdings@gmail.com)" } });
  if (!res.ok) throw new Error(url + " -> " + res.status);
  return Buffer.from(await res.arrayBuffer());
}

const lightnessOf = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/**
 * The logo's background, if it has one: the most common opaque colour around its
 * edge. Returns null when the edge is mostly transparent - the mark has no box.
 */
function detectBox(data: Buffer, width: number, height: number) {
  const band = Math.max(2, Math.round(Math.min(width, height) * 0.04));
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  let edge = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= band && x < width - band && y >= band && y < height - band) continue;
      edge++;
      const i = (y * width + x) * 4;
      if (data[i + 3] < 230) continue;
      // Quantised to 32 levels a channel, so anti-aliasing does not split a colour.
      const key = (data[i] >> 3) * 1024 + (data[i + 1] >> 3) * 32 + (data[i + 2] >> 3);
      const bucket = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      bucket.n++;
      bucket.r += data[i];
      bucket.g += data[i + 1];
      bucket.b += data[i + 2];
      counts.set(key, bucket);
    }
  }

  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const bucket of counts.values()) if (!best || bucket.n > best.n) best = bucket;
  if (!best || best.n / edge < BOX_SHARE) return null;
  return lightnessOf(best.r / best.n, best.g / best.n, best.b / best.n);
}

/** The most common opaque colour across the whole logo, as lightness. */
function dominantLightness(data: Buffer, width: number, height: number) {
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < width * height; i++) {
    const at = i * 4;
    if (data[at + 3] < 230) continue;
    const key = (data[at] >> 3) * 1024 + (data[at + 1] >> 3) * 32 + (data[at + 2] >> 3);
    const bucket = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bucket.n++;
    bucket.r += data[at];
    bucket.g += data[at + 1];
    bucket.b += data[at + 2];
    counts.set(key, bucket);
  }
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const bucket of counts.values()) if (!best || bucket.n > best.n) best = bucket;
  return best ? lightnessOf(best.r / best.n, best.g / best.n, best.b / best.n) : null;
}

/** Whether ink on a transparent ground is predominantly light. */
function inkIsLight(data: Buffer, width: number, height: number) {
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < width * height; i++) {
    const a = data[i * 4 + 3] / 255;
    if (a < 0.5) continue;
    sum += lightnessOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) * a;
    weight += a;
  }
  return weight === 0 ? true : sum / weight > 0.5;
}

async function convert(source: Source) {
  const input = await fetchImage(source.url);
  const isSvg = source.url.toLowerCase().includes(".svg");

  // Vectors are rasterised densely so the mark is crisp before it is resized.
  const { data, info } = await sharp(input, isSvg ? { density: 600 } : {})
    .resize(LONG_EDGE, LONG_EDGE, { fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const box = source.box === "dominant" ? dominantLightness(data, info.width, info.height) : detectBox(data, info.width, info.height);
  const light = box === null ? inkIsLight(data, info.width, info.height) : false;
  const out = Buffer.alloc(info.width * info.height * 4);

  for (let i = 0; i < info.width * info.height; i++) {
    const a = data[i * 4 + 3] / 255;
    const lightness = lightnessOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);

    let ink: number;
    if (box !== null) {
      // Distance from the box, scaled so the furthest possible tone is full white,
      // then lifted slightly so mid-tones stay visible as grey.
      const span = Math.max(box, 1 - box) || 1;
      ink = Math.pow(Math.abs(lightness - box) / span, 0.7);
    } else {
      ink = light ? lightness : 1 - lightness;
    }

    // A small floor and stretch, so anti-aliasing leaves no grey haze on black.
    const alpha = Math.max(0, Math.min(1, (a * ink - 0.07) / 0.86));
    out[i * 4] = 255;
    out[i * 4 + 1] = 255;
    out[i * 4 + 2] = 255;
    out[i * 4 + 3] = Math.round(alpha * 255);
  }

  const mono = await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } })
    .trim({ threshold: 1 })
    .png({ compressionLevel: 9 })
    .toBuffer();

  await writeFile("public/logos/" + source.file, mono);
  if (process.env.PREVIEW_DIR) {
    await writeFile(process.env.PREVIEW_DIR + "/" + source.file, await sharp(mono).flatten({ background: "#000000" }).png().toBuffer());
  }

  const meta = await sharp(mono).metadata();
  const how = box !== null ? "box L=" + box.toFixed(2) : light ? "light ink" : "dark ink";
  console.log(source.file.padEnd(20) + String(meta.width + "x" + meta.height).padEnd(9) + " " + how);
}

await mkdir("public/logos", { recursive: true });
for (const source of SOURCES) await convert(source);
