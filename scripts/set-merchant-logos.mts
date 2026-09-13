import { prisma } from "../lib/prisma";

/**
 * Sets each pilot merchant's logo.
 *
 * Every logo is the brand's own published mark, referenced from where the brand
 * or an established reference publishes it, and shown as published: not redrawn,
 * recoloured, cropped or stretched. Nothing here is generated. A merchant with no
 * genuine published logo is left blank rather than given an invented one.
 *
 * Run with: npx tsx --env-file=.env scripts/set-merchant-logos.mts
 */

type Logo = {
  id: string;
  logoUrl: string | null;
  /** Published in white, so it needs a dark tile to be visible at all. */
  logoOnDark: boolean;
  source: string;
};

const LOGOS: Logo[] = [
  {
    id: "vendor_freshstop_umkomaas",
    logoUrl: "https://freshsto-cdn.s3.eu-central-1.amazonaws.com/wp-content/uploads/2025/08/22074549/FreshStop-Long-Logo_White-768x119.webp",
    logoOnDark: true,
    source: "freshstop.co.za site header",
  },
  {
    id: "vendor_kfc_umkomaas",
    logoUrl: "https://upload.wikimedia.org/wikipedia/commons/f/ff/Kentucky_Fried_Chicken_201x_logo.svg",
    logoOnDark: false,
    source: "Wikimedia Commons, Kentucky Fried Chicken 201x logo",
  },
  {
    // Not "File:Logo Engen.jpg" on Commons: that is Engen Capital, a leasing
    // company. This is the Engen Petroleum mark used on the Wikipedia article.
    id: "vendor_engen_allys_umkomaas",
    logoUrl: "https://upload.wikimedia.org/wikipedia/en/9/90/Engen_Petroleum_logo.svg",
    logoOnDark: false,
    source: "English Wikipedia, Engen Petroleum logo",
  },
  {
    id: "vendor_cityfuel_umkomaas",
    logoUrl: "https://cityfuel.co.za/wp-content/uploads/2023/11/CITYFUEL-logo.png",
    logoOnDark: true,
    source: "cityfuel.co.za site header",
  },
  {
    // No published logo could be found for this restaurant. Left blank rather
    // than invented; the storefront shows the merchant's initial instead.
    id: "vendor_copper_chimney_umkomaas",
    logoUrl: null,
    logoOnDark: false,
    source: "none found",
  },
];

for (const logo of LOGOS) {
  const result = await prisma.vendor.updateMany({
    where: { id: logo.id },
    data: { logoUrl: logo.logoUrl, logoOnDark: logo.logoOnDark },
  });
  console.log(
    (result.count ? "set   " : "missing ") + logo.id.padEnd(34) + (logo.logoUrl ? "from " + logo.source : "no logo (" + logo.source + ")"),
  );
}
