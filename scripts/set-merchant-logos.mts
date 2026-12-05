import { prisma } from "../lib/prisma";

/**
 * Points every pilot merchant and its brand artwork at the monochrome logos.
 *
 * All logos follow NOWWW's monochrome treatment: white on black. The files in
 * public/logos are produced by scripts/build-mono-logos.mts from each brand's own
 * published mark, converted by luminance so the drawing survives as white on
 * black rather than collapsing into a silhouette. Brand marks are used at the
 * owner's direction.
 *
 * A merchant with no published logo is left blank rather than given an invented
 * one; the storefront shows its initial instead.
 *
 * Run with: npx tsx --env-file=.env scripts/set-merchant-logos.mts
 */

const MERCHANT_LOGOS: Array<{ id: string; logoUrl: string | null; source: string }> = [
  { id: "vendor_freshstop_umkomaas", logoUrl: "/logos/freshstop.png", source: "freshstop.co.za site header" },
  { id: "vendor_kfc_umkomaas", logoUrl: "/logos/kfc.png", source: "Kentucky Fried Chicken 201x logo, Wikimedia Commons" },
  // Not "File:Logo Engen.jpg" on Commons: that is Engen Capital, a leasing
  // company. This is the Engen Petroleum mark used on the Wikipedia article.
  { id: "vendor_engen_allys_umkomaas", logoUrl: "/logos/engen.png", source: "Engen Petroleum logo, English Wikipedia" },
  { id: "vendor_cityfuel_umkomaas", logoUrl: "/logos/cityfuel.png", source: "cityfuel.co.za site header" },
  { id: "vendor_copper_chimney_umkomaas", logoUrl: null, source: "none found" },
];

/** Brand artwork used as product pictures, moved from the colour originals. */
const PRODUCT_ART: Array<{ from: string; to: string }> = [
  {
    from: "https://freshsto-cdn.s3.eu-central-1.amazonaws.com/wp-content/uploads/2025/09/08084111/Grill-To-Go-Logo_Colour-768x466.webp",
    to: "/logos/grill-to-go.png",
  },
  {
    from: "https://freshsto-cdn.s3.eu-central-1.amazonaws.com/wp-content/uploads/2025/09/01100912/Chrispy-Chicken-Logo_Colour-768x466.webp",
    to: "/logos/crispy-chicken.png",
  },
];

for (const logo of MERCHANT_LOGOS) {
  const result = await prisma.vendor.updateMany({
    where: { id: logo.id },
    // Every logo file is white, so every tile is dark.
    data: { logoUrl: logo.logoUrl, logoOnDark: true },
  });
  console.log((result.count ? "set     " : "missing ") + logo.id.padEnd(34) + (logo.logoUrl ?? "no logo (" + logo.source + ")"));
}

for (const art of PRODUCT_ART) {
  const result = await prisma.product.updateMany({ where: { imageUrl: art.from }, data: { imageUrl: art.to } });
  console.log("product art -> " + art.to + ": " + result.count + " product(s)");
}
