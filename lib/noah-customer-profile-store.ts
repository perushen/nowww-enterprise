import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import type { Identity } from "./auth/identity";
import { applyProfileOperation, readCustomerProfile, type ProfileOperation } from "./noah-customer-profile";

export type ProfileActor = Pick<Identity, "userId" | "supabaseId" | "role" | "mode">;
export function mayPersonalise(actor: ProfileActor | null): actor is ProfileActor & { supabaseId: string } {
  return !!actor && actor.mode === "supabase" && actor.role === "USER" && !!actor.supabaseId;
}
export class CustomerProfileError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export async function loadCustomerProfile(actor: ProfileActor) {
  if (!mayPersonalise(actor)) throw new CustomerProfileError("Customer sign-in required.", 401);
  const user = await prisma.user.findFirst({ where: { id: actor.userId, supabaseId: actor.supabaseId, role: "USER" }, select: { address: true } });
  if (!user) throw new CustomerProfileError("Customer profile unavailable.", 404);
  const address = user.address && typeof user.address === "object" && !Array.isArray(user.address) ? user.address : {};
  return readCustomerProfile((address as Record<string, unknown>).noahProfile);
}
/** Locks the same row as account-profile and registration writers: deletion cannot be resurrected by a stale address merge. */
export async function changeCustomerProfile(tx: Prisma.TransactionClient, actor: ProfileActor, operation: ProfileOperation, expectedUpdatedAt: string | null) {
  if (!mayPersonalise(actor)) throw new CustomerProfileError("Customer sign-in required.", 401);
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${actor.userId} AND "supabaseId" = ${actor.supabaseId} AND "role" = 'USER' FOR UPDATE`;
  const user = await tx.user.findFirst({ where: { id: actor.userId, supabaseId: actor.supabaseId, role: "USER" }, select: { address: true } });
  if (!user) throw new CustomerProfileError("Customer profile unavailable.", 404);
  const address = user.address && typeof user.address === "object" && !Array.isArray(user.address) ? { ...user.address } as Record<string, Prisma.InputJsonValue> : {};
  const current = readCustomerProfile(address.noahProfile);
  if (current.updatedAt !== expectedUpdatedAt) throw new CustomerProfileError("Your preferences changed in another tab. Reload them before saving.", 409);
  const now = new Date(Math.max(Date.now(), current.updatedAt ? Date.parse(current.updatedAt) + 1 : 0)).toISOString();
  const next = applyProfileOperation(current, operation, now);
  if (!next) throw new CustomerProfileError("Review your preference choices and consent.", 400);
  if (operation.op === "delete") delete address.noahProfile;
  else address.noahProfile = JSON.parse(JSON.stringify(next)) as Prisma.InputJsonValue;
  const result = await tx.user.updateMany({ where: { id: actor.userId, supabaseId: actor.supabaseId, role: "USER" }, data: { address: address as Prisma.InputJsonObject } });
  if (result.count !== 1) throw new CustomerProfileError("Customer profile unavailable.", 404);
  return next;
}
