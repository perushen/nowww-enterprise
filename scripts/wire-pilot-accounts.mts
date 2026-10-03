import { prisma } from "../lib/prisma";

/**
 * Wires real, signed-in people to the pilot's merchant and driver records.
 *
 * The FreshStop storefront was seeded with a placeholder owner that has no auth
 * identity, so nobody can sign in as the merchant and see their own orders. A
 * driver record with no approval is never offered a job. Both need a real
 * account behind them, and accounts are registered by a person through the app —
 * not minted here.
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/wire-pilot-accounts.mts
 *   npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --merchant owner@example.com
 *   npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --vendor vendor_kfc_umkomaas --merchant owner@example.com
 *   npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --driver driver@example.com
 *
 *   npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --vendor vendor_kfc_umkomaas --confirm-pickup
 *
 * --vendor names which pilot proposal store the owner takes over (FreshStop if
 * omitted). Linking is the step before an operator switches the store live
 * from /admin/approvals (lib/proposal-go-live.ts). The owner signs up as a
 * customer first (/onboard/customer); registering at /onboard/merchant would
 * give them a second, empty store.
 *
 * --confirm-pickup records that someone has stood at the shop door and the pin
 * is right. Run it only then: drivers are sent to it. It is cleared by itself
 * if the merchant later moves the pickup point.
 *
 * With no arguments it only reports; it changes nothing.
 */

function arg(name: string, lower = true) {
  const i = process.argv.indexOf("--" + name);
  const value = i >= 0 ? process.argv[i + 1]?.trim() : undefined;
  return value && lower ? value.toLowerCase() : value;
}

/** Which pilot proposal store; FreshStop when not named, as before. */
const VENDOR_ID = arg("vendor", false) || "vendor_freshstop_umkomaas";

async function report() {
  const vendor = await prisma.vendor.findUnique({
    where: { id: VENDOR_ID },
    include: { user: { select: { email: true, supabaseId: true } } },
  });
  const drivers = await prisma.driver.findMany({
    include: { user: { select: { email: true, supabaseId: true } } },
  });

  console.log("\nMERCHANT");
  if (!vendor) console.log("  the vendor row " + VENDOR_ID + " is missing; check --vendor or run its seed first");
  else {
    console.log("  " + vendor.businessName);
    console.log("  owner account : " + vendor.user.email);
    console.log(
      "  can sign in   : " +
        (vendor.user.supabaseId
          ? "yes"
          : "NO — placeholder owner, so the merchant console cannot be shown to them"),
    );
  }

  // A pin nobody has stood at is a guess, and a driver will trust it anyway.
  const stores = await prisma.vendor.findMany({
    select: { businessName: true, pickupVerified: true, user: { select: { address: true } } },
    orderBy: { businessName: "asc" },
  });
  console.log("\nPICKUP POINTS");
  for (const store of stores) {
    const place = store.user.address as { address?: string; lat?: number; lng?: number } | null;
    const where = place?.lat != null ? place.lat + ", " + place.lng : "no coordinates";
    console.log("  " + (store.pickupVerified ? "[confirmed]   " : "[UNCONFIRMED] ") + store.businessName + "  " + where);
  }
  const unconfirmed = stores.filter((s) => !s.pickupVerified).length;
  if (unconfirmed) {
    console.log("  " + unconfirmed + " store(s) sit on a pickup point nobody has confirmed - do not send a driver to one");
  }

  console.log("\nDRIVERS");
  if (!drivers.length) console.log("  none");
  for (const d of drivers) {
    console.log(
      "  " + d.user.email +
        "  approval=" + d.approvalStatus +
        "  status=" + d.status +
        (d.user.supabaseId ? "" : "  (no auth identity — cannot sign in)"),
    );
  }
  const ready = drivers.filter((d) => d.approvalStatus === "APPROVED" && d.user.supabaseId);
  console.log("\n  drivers that can actually take a job: " + ready.length);
}

async function linkMerchant(email: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error("No account for " + email + ". Register it at /onboard/merchant first.");
  // Without a Supabase identity the console still cannot be opened, so this
  // fails rather than silently producing the same dead end.
  if (!user.supabaseId) {
    throw new Error(
      email + " exists but has no auth identity. Finish sign-up and confirm the email, then run this again.",
    );
  }

  const vendor = await prisma.vendor.findUnique({ where: { id: VENDOR_ID }, include: { user: { select: { address: true } } } });
  if (!vendor) throw new Error("The vendor row " + VENDOR_ID + " is missing; check --vendor or run its seed first.");

  const existing = await prisma.vendor.findUnique({ where: { userId: user.id } });
  if (existing && existing.id !== VENDOR_ID) {
    throw new Error(email + " already owns merchant " + existing.businessName + "; use a different account.");
  }

  await prisma.$transaction([
    // The pickup point lives on the owner's address, and delivery quotes refuse
    // to price without it, so it moves with the account rather than being left
    // behind on the placeholder.
    prisma.user.update({ where: { id: user.id }, data: { role: "VENDOR", address: vendor.user.address ?? undefined } }),
    prisma.vendor.update({ where: { id: VENDOR_ID }, data: { userId: user.id } }),
  ]);

  console.log("linked " + email + " to " + vendor.businessName);
  console.log("they can now sign in and open /merchant to see their own orders");
}

async function approveDriver(email: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error("No account for " + email + ". Register it at /onboard/driver first.");
  const record = await prisma.driver.findUnique({ where: { userId: user.id } });
  if (!record) throw new Error(email + " has no driver record. Complete driver onboarding first.");
  if (!user.supabaseId) {
    throw new Error(email + " has no auth identity, so they could never sign in to accept a job.");
  }

  const driver = await prisma.driver.update({
    where: { id: record.id },
    data: {
      approvalStatus: "APPROVED",
      approvalNote: "Approved for the Umkomaas pilot.",
      approvalUpdatedAt: new Date(),
    },
  });

  console.log("approved driver " + email + " (status " + driver.status + ")");
  console.log("they must go online in the app, and be within the dispatch radius of the store, to be offered a job");
}

async function confirmPickup() {
  const vendor = await prisma.vendor.findUnique({ where: { id: VENDOR_ID }, include: { user: { select: { address: true } } } });
  if (!vendor) throw new Error("The vendor row " + VENDOR_ID + " is missing; check --vendor.");
  const place = vendor.user.address as { address?: string; lat?: number; lng?: number } | null;
  if (typeof place?.lat !== "number" || typeof place?.lng !== "number") {
    throw new Error(vendor.businessName + " has no pickup coordinates. The owner saves the pickup address on /merchant first.");
  }
  await prisma.vendor.update({ where: { id: VENDOR_ID }, data: { pickupVerified: true } });
  console.log("pickup confirmed for " + vendor.businessName + ": " + (place.address ?? "") + " (" + place.lat + ", " + place.lng + ")");
}

const merchant = arg("merchant");
const driver = arg("driver");

if (merchant) await linkMerchant(merchant);
if (process.argv.includes("--confirm-pickup")) await confirmPickup();
if (driver) await approveDriver(driver);
await report();
