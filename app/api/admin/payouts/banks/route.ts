import { jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { requireAdminApi } from "@/lib/auth/admin";
import { transfersConfigured } from "@/lib/env";
import { TransfersUnavailable, listBanks } from "@/lib/paystack-transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The banks the provider will pay, for the operator's picker.
 *
 * A typed bank code is a wrong bank code. The list comes from the provider so
 * the operator chooses rather than transcribes, which removes the one field on
 * the form where a typo sends money somewhere real and wrong.
 */
async function _get(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  if (!transfersConfigured()) return jsonOk({ banks: [], transfersAvailable: false });

  try {
    return jsonOk({ banks: await listBanks("ZAR"), transfersAvailable: true });
  } catch (err) {
    if (err instanceof TransfersUnavailable) return jsonError(err.message, err.status);
    return jsonError("The bank list could not be loaded from the payment provider.", 502);
  }
}

export const GET = observed("/api/admin/payouts/banks", _get);
