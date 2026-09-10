import sharp from "sharp";
import { writeFile } from "node:fs/promises";

/**
 * Builds the NOWWW browser icons from the brand mark.
 *
 * The source mark is white on transparent and sits in a lot of empty canvas, so
 * used directly it is nearly invisible on a light tab bar and tiny everywhere.
 * This trims the padding and sets the mark on the graphite ground from the dark
 * theme, which reads on a light tab bar and a dark one alike.
 *
 * Run with: npx tsx scripts/build-favicon.mts
 */

const SOURCE = "public/nowww-icon.png";
/** --bg from the dark theme. */
const GROUND = { r: 0x10, g: 0x14, b: 0x18, alpha: 1 };
/** Share of the tile the mark occupies; the rest is breathing room. */
const MARK_SCALE = 0.62;

async function tile(size: number) {
  const mark = await sharp(SOURCE)
    .trim() // drop the transparent border the source ships with
    .resize(Math.round(size * MARK_SCALE), Math.round(size * MARK_SCALE), {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .toBuffer();

  return sharp({ create: { width: size, height: size, channels: 4, background: GROUND } })
    .composite([{ input: mark, gravity: "centre" }])
    .png()
    .toBuffer();
}

/**
 * An ICO wrapping PNG payloads.
 *
 * sharp cannot write .ico, and the container is simple enough to build: a
 * directory of entries followed by the images. Browsers request /favicon.ico
 * whatever the markup says, so this still has to exist.
 */
function ico(images: Array<{ size: number; data: Buffer }>) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  let offset = 6 + images.length * 16;
  const entries: Buffer[] = [];

  for (const image of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(image.size >= 256 ? 0 : image.size, 0); // 0 means 256
    entry.writeUInt8(image.size >= 256 ? 0 : image.size, 1);
    entry.writeUInt8(0, 2); // palette size
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(image.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += image.data.length;
  }

  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

async function main() {
  const icoSizes = [16, 32, 48];
  const rendered = await Promise.all(icoSizes.map(async (size) => ({ size, data: await tile(size) })));
  await writeFile("app/favicon.ico", ico(rendered));

  // Next serves these from the app directory and links them itself.
  await writeFile("app/icon.png", await tile(512));
  await writeFile("app/apple-icon.png", await tile(180));

  // Referenced by site.webmanifest for installed shortcuts.
  await writeFile("public/nowww-icon-192.png", await tile(192));
  await writeFile("public/nowww-icon-512.png", await tile(512));

  console.log("favicon.ico  " + icoSizes.join("/") + "px");
  console.log("app/icon.png 512px, app/apple-icon.png 180px");
  console.log("public/nowww-icon-192.png, public/nowww-icon-512.png");
}

await main();
