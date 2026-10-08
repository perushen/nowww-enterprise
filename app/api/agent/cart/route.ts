import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { CommerceError, commerceSelection } from "@/lib/agent-commerce";
import { readCart, writeCart, CartConflict } from "@/lib/commerce-cart";
import { ValidationError, only, readJsonObject } from "@/lib/validate";
import { enforceShared } from "@/lib/rate-limit-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to open your basket.", 401);
  try {
    const cart = await readCart(identity.userId);
    return jsonOk({ cart, products: await commerceSelection(cart.items.map(i => i.productId)) });
  } catch { return jsonError("Your basket could not load. Try again in a moment.", 503); }
}
export async function PUT(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to change your basket.", 401);
  const limited = await enforceShared(req, "checkout", identity.userId, "Wait a moment before changing your basket again.");
  if (limited) return limited;
  try {
    const body = await readJsonObject(req); only(body, ["version", "items", "constraints", "reset"]);
    if (body.reset !== undefined && typeof body.reset !== "boolean") throw new ValidationError("Choose whether to start a new basket.");
    const cart = await writeCart(identity.userId, body.version as number, body.items, { constraints: body.constraints, reset: body.reset === true });
    return jsonOk({ cart });
  } catch (error) {
    if (error instanceof CartConflict) return jsonError(error.message, 409);
    if (error instanceof CommerceError || error instanceof ValidationError) return jsonError(error.message, 400);
    return jsonError("Your basket could not be saved. Reload it before trying again.", 503);
  }
}
