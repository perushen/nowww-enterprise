import { jsonCreated, jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";
import { getAdminSession, requireAdminApi } from "@/lib/auth/admin";
import { enforceShared } from "@/lib/rate-limit-store";
import { transfersConfigured } from "@/lib/env";
import { PayoutError, payoutRecipientFor, rememberRecipient } from "@/lib/payouts";
import { TransfersUnavailable, createRecipient } from "@/lib/paystack-transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Registering the bank account a party is paid into.
 *
 * THE ACCOUNT NUMBER IS NOT STORED, AND THIS ROUTE IS WHERE THAT IS TRUE OR NOT.
 *
 * The operator reads it off the applicant's uploaded bank letter and posts it
 * here. It goes straight to the provider, which returns an opaque code, and only
 * the code plus the last four digits are written down. The number exists in this
 * process for the length of one request. So: it is never logged, never echoed
 * back, and never put in an error message -- and because `observed()` logs only
 * route, method and status, a failure here cannot carry it into a log either.
 *
 * The account name comes back from the bank rather than from the operator's
 * typing. That is the one moment when "the letter says one company and the
 * account belongs to another" is visible, so it is returned for the operator to
 * confirm.
 */
const ACTORS = ["MERCHANT", "DRIVER"] as const;
type Actor = (typeof ACTORS)[number];

async function _get(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const actor = String(url.searchParams.get("actor") || "").toUpperCase() as Actor;
  const id = (url.searchParams.get("id") || "").trim();
  if (!ACTORS.includes(actor) || !id) return jsonError("Provide actor MERCHANT or DRIVER and an id.", 400);

  const account = await payoutRecipientFor(actor === "MERCHANT" ? { vendorId: id } : { driverId: id });
  return jsonOk({ account, transfersAvailable: transfersConfigured() });
}

async function _post(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);
  const operator = session.email || "operator";

  const limited = await enforceShared(req, "checkout", operator);
  if (limited) return limited;

  if (!transfersConfigured()) {
    return jsonError("Transfers are not enabled on this deployment, so there is no account to register yet.", 503);
  }

  let body: { actor?: string; id?: string; accountNumber?: unknown; bankCode?: unknown; name?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // null and [] are valid JSON: req.json() returns them and the catch
  // above never runs, so a property access on one is an uncaught TypeError.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  const actor = String(body.actor || "").toUpperCase() as Actor;
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const accountNumber = typeof body.accountNumber === "string" ? body.accountNumber.replace(/\s/g, "") : "";
  const bankCode = typeof body.bankCode === "string" ? body.bankCode.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";

  if (!ACTORS.includes(actor) || !id) return jsonError("Provide actor MERCHANT or DRIVER and an id.", 400);
  // Shape only. South African account numbers vary in length by bank, so this
  // refuses what is obviously not one and leaves the real check to the provider,
  // which is the only thing that can actually resolve an account.
  if (!/^[0-9]{6,20}$/.test(accountNumber)) return jsonError("An account number is 6 to 20 digits.", 400);
  if (!/^[0-9]{3,10}$/.test(bankCode)) return jsonError("Choose the bank from the list.", 400);
  if (!name) return jsonError("The account holder's name is on the bank letter. Enter it.", 400);

  const party = actor === "MERCHANT"
    ? await prisma.vendor.findUnique({ where: { id }, select: { id: true } })
    : await prisma.driver.findUnique({ where: { id }, select: { id: true } });
  if (!party) return jsonError("That account no longer exists.", 404);

  let created;
  try {
    created = await createRecipient({ accountNumber, bankCode, name });
  } catch (err) {
    if (err instanceof TransfersUnavailable) return jsonError(err.message, err.status);
    // Deliberately not the provider's message: it can quote the account number
    // back, and this response is written to a screen and possibly a screenshot.
    return jsonError("The payment provider would not accept those bank details. Check them against the letter.", 502);
  }

  try {
    const stored = await rememberRecipient({
      recipient: actor,
      ...(actor === "MERCHANT" ? { vendorId: id } : { driverId: id }),
      recipientCode: created.recipientCode,
      bankName: created.bankName,
      last4: created.last4,
      accountName: created.accountName,
      currency: created.currency,
      createdById: operator,
    });
    return jsonCreated({
      account: {
        id: stored.id, bankName: stored.bankName, last4: stored.last4,
        accountName: stored.accountName, currency: stored.currency,
      },
      /**
       * The bank's spelling, for the operator to check against the letter. If
       * these disagree, the money is about to go to the wrong company.
       */
      confirm: `The bank holds this account as "${created.accountName}". Check that against the letter before paying.`,
    });
  } catch (err) {
    if (err instanceof PayoutError) return jsonError(err.message, 400);
    throw err;
  }
}

export const GET = observed("/api/admin/payouts/recipients", _get);
export const POST = observed("/api/admin/payouts/recipients", _post);
