import { prisma } from "@/lib/prisma";
import { hasSupabase } from "@/lib/env";
import { readUploads } from "@/lib/onboarding-uploads";

/**
 * Switching a pilot proposal store live, in place.
 *
 * A pilot proposal (`Vendor.proposalOnly`) is a real business listed before it
 * agreed to supply: its storefront and products are there to be shown, and no
 * card can be charged against it. When that business signs, the owner decided
 * (3 October) that the operator switches the same listing live rather than the
 * store registering again -- it keeps its page, its products and its place.
 *
 * That moves money: from the moment it runs, customers pay this store. So it
 * is an operator action with a typed confirmation, and it refuses until every
 * readiness check below passes on the server. Nothing here can be satisfied by
 * the request saying so.
 *
 * And it never sells an invented price. A proposal's prices are indicative
 * (`priceConfirmed: false`). Going live hides every product whose price the
 * owner has not confirmed; each comes back when the owner saves it with its
 * real price, which is what confirms it (app/api/vendors/products).
 */

/** The placeholder owner every proposal seed creates; no person can sign in as it. */
export const PLACEHOLDER_OWNER = /@proposal\.nowww\.invalid$/i;

export type ReadinessCheck = { id: string; label: string; ok: boolean; detail: string };

export type GoLiveSnapshot = {
  /** Named in the instructions so the operator can copy them as they are. */
  id?: string;
  businessName: string;
  proposalOnly: boolean;
  approvalStatus: string;
  pickupVerified: boolean;
  owner: { email: string; supabaseId: string | null; documents: Array<{ kind: string; uploadedAt: Date | string }> };
  confirmedAvailable: number;
  unconfirmedAvailable: number;
};

/** Every check, passed or not, so the operator sees all that remains in one go. */
export function goLiveChecks(s: GoLiveSnapshot, supabase = hasSupabase()): ReadinessCheck[] {
  const placeholder = PLACEHOLDER_OWNER.test(s.owner.email);
  const uploads = readUploads(s.owner.documents, "MERCHANT");
  const store = s.id ?? "<store id>";
  return [
    {
      id: "proposal",
      label: "Listed as a pilot proposal",
      ok: s.proposalOnly,
      detail: s.proposalOnly ? "Yes" : "Already live: nothing to switch.",
    },
    {
      id: "standing",
      label: "Not suspended or rejected",
      ok: s.approvalStatus !== "SUSPENDED" && s.approvalStatus !== "REJECTED",
      detail: s.approvalStatus,
    },
    {
      id: "owner",
      label: "The owner's own account is linked",
      ok: !placeholder && (!supabase || Boolean(s.owner.supabaseId)),
      detail: placeholder
        ? `Still the placeholder owner. The owner signs up at /onboard/customer (not /onboard/merchant, which would make a second store), then link them: npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --vendor ${store} --merchant <their email>`
        : supabase && !s.owner.supabaseId
          ? `${s.owner.email} has not finished signing up, so they could never open their console.`
          : s.owner.email,
    },
    {
      id: "documents",
      label: "Required documents uploaded",
      ok: uploads.missingRequired.length === 0,
      detail: uploads.missingRequired.length ? `Missing: ${uploads.missingRequired.join(", ")}` : "All uploaded",
    },
    {
      id: "pickup",
      label: "Pickup point confirmed at the shop door",
      ok: s.pickupVerified,
      detail: s.pickupVerified ? "Confirmed" : `A driver would be sent to a guess. Stand at the shop door, then: npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --vendor ${store} --confirm-pickup`,
    },
    {
      id: "prices",
      label: "At least one product at a price the owner confirmed",
      ok: s.confirmedAvailable > 0,
      detail:
        `${s.confirmedAvailable} confirmed` +
        (s.unconfirmedAvailable ? `; ${s.unconfirmedAvailable} unconfirmed will be hidden until the owner saves each with its real price` : ""),
    },
  ];
}

async function snapshot(vendorId: string): Promise<(GoLiveSnapshot & { id: string; userId: string }) | null> {
  const vendor = await prisma.vendor.findUnique({
    where: { id: vendorId },
    select: {
      id: true, userId: true, businessName: true, proposalOnly: true, approvalStatus: true, pickupVerified: true,
      user: { select: { email: true, supabaseId: true, documents: { select: { kind: true, uploadedAt: true } } } },
    },
  });
  if (!vendor) return null;
  const [confirmedAvailable, unconfirmedAvailable] = await Promise.all([
    prisma.product.count({ where: { vendorId, available: true, priceConfirmed: true } }),
    prisma.product.count({ where: { vendorId, available: true, priceConfirmed: false } }),
  ]);
  return {
    id: vendor.id, userId: vendor.userId, businessName: vendor.businessName, proposalOnly: vendor.proposalOnly,
    approvalStatus: vendor.approvalStatus, pickupVerified: vendor.pickupVerified,
    owner: { email: vendor.user.email, supabaseId: vendor.user.supabaseId, documents: vendor.user.documents },
    confirmedAvailable, unconfirmedAvailable,
  };
}

export async function goLiveReadiness(vendorId: string) {
  const s = await snapshot(vendorId);
  if (!s) return null;
  const checks = goLiveChecks(s);
  return { vendorId: s.id, businessName: s.businessName, ready: checks.every((c) => c.ok), checks, willHide: s.unconfirmedAvailable };
}

export type GoLiveResult =
  | { ok: true; businessName: string; hidden: number; userId: string }
  | { ok: false; status: number; error: string; checks?: ReadinessCheck[] };

/**
 * Switch it live. `typedName` must be the store's name exactly: the operator
 * typing which store they mean is the confirmation, not a checkbox.
 */
export async function switchProposalLive(input: { vendorId: string; typedName: string; operator: string }): Promise<GoLiveResult> {
  const s = await snapshot(input.vendorId);
  if (!s) return { ok: false, status: 404, error: "Merchant not found" };
  if (input.typedName.trim() !== s.businessName) {
    return { ok: false, status: 400, error: `Type the store's name exactly to confirm: ${s.businessName}` };
  }
  const checks = goLiveChecks(s);
  const failing = checks.filter((c) => !c.ok);
  if (failing.length) {
    return { ok: false, status: 409, error: `Not ready: ${failing.map((c) => c.label.toLowerCase()).join("; ")}.`, checks };
  }

  const now = new Date();
  const hidden = await prisma.$transaction(async (tx) => {
    // Conditional on still being a proposal, so two operators pressing at once
    // cannot both switch it, hide products twice and both notify.
    const switched = await tx.vendor.updateMany({
      where: { id: s.id, proposalOnly: true },
      data: {
        proposalOnly: false,
        proposalNote: null,
        approvalStatus: "APPROVED",
        approvalUpdatedAt: now,
        approvedById: input.operator,
        approvalNote: `LIVE: switched from pilot proposal by ${input.operator} on ${now.toISOString().slice(0, 10)}.`,
      },
    });
    if (!switched.count) return null;
    // Never sell an invented price: hidden, not deleted, until the owner confirms each.
    return tx.product.updateMany({ where: { vendorId: s.id, available: true, priceConfirmed: false }, data: { available: false } });
  });
  if (!hidden) return { ok: false, status: 409, error: "Another operator has just switched this store live." };
  return { ok: true, businessName: s.businessName, hidden: hidden.count, userId: s.userId };
}
