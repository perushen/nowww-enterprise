import { prisma } from "../lib/prisma";
import { confirmStorePickup, linkStoreOwner, maskedEmail } from "../lib/pilot-accounts";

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
 *   npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --vendor vendor_kfc_umkomaas --merchant owner@example.com
 *   npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --driver driver@example.com
 *
 *   npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --vendor vendor_kfc_umkomaas --confirm-pickup
 *
 * --vendor names which pilot proposal store the owner takes over, and is
 * required for anything that changes a store: guessing it once handed the
 * wrong store to an owner. Only a store still held by its placeholder owner is
 * linked; taking a store from a real owner needs --force as well. Linking is
 * the step before an operator switches the store live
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

/** Which pilot proposal store. Reporting falls back to FreshStop; changes never do. */
const NAMED_VENDOR = arg("vendor", false);
const VENDOR_ID = NAMED_VENDOR || "vendor_freshstop_umkomaas";
const FORCE = process.argv.includes("--force");

const masked = maskedEmail;

function requireNamedVendor(action: string) {
  if (!NAMED_VENDOR) throw new Error("Name the store to " + action + ": add --vendor <store id>. Nothing was changed.");
}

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
    console.log("  owner account : " + masked(vendor.user.email));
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
      "  " + masked(d.user.email) +
        "  approval=" + d.approvalStatus +
        "  status=" + d.status +
        (d.user.supabaseId ? "" : "  (no auth identity — cannot sign in)"),
    );
  }
  const ready = drivers.filter((d) => d.approvalStatus === "APPROVED" && d.user.supabaseId);
  console.log("\n  drivers that can actually take a job: " + ready.length);
}

async function linkMerchant(email: string) {
  requireNamedVendor("link");
  const result = await linkStoreOwner({ vendorId: VENDOR_ID, email, force: FORCE });
  console.log(result.alreadyLinked
    ? email + " already owns " + result.businessName + "; nothing to do"
    : "linked " + email + " to " + result.businessName + "\nthey can now sign in and open /merchant to see their own orders");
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
  requireNamedVendor("confirm the pickup of");
  const place = await confirmStorePickup(VENDOR_ID);
  console.log("pickup confirmed for " + place.businessName + ": " + place.address + " (" + place.lat + ", " + place.lng + ")");
}

const merchant = arg("merchant");
const driver = arg("driver");

if (merchant) await linkMerchant(merchant);
if (process.argv.includes("--confirm-pickup")) await confirmPickup();
if (driver) await approveDriver(driver);
await report();
