/** Browser recovery stores only an opaque quote ID. Never tokens or locations. */
export type RecoveryStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const transportRecoveryKey = (owner: string) => `nowww-transport-confirmation:${owner}`;
export function readTransportRecovery(storage: RecoveryStorage, owner: string): string | null {
  const raw = storage.getItem(transportRecoveryKey(owner));
  if (raw === null) return null;
  const saved: unknown = JSON.parse(raw);
  if (!saved || typeof saved !== "object" || Array.isArray(saved) || Object.keys(saved).length !== 1 || !("quoteId" in saved) || typeof saved.quoteId !== "string" || !/^[a-zA-Z0-9_-]{1,160}$/.test(saved.quoteId)) throw new Error("The original request reference could not be read.");
  return saved.quoteId;
}
export function saveTransportRecovery(storage: RecoveryStorage, owner: string, quoteId: string) {
  if (!owner || !/^[a-zA-Z0-9_-]{1,160}$/.test(quoteId)) throw new Error("Invalid request reference.");
  if (readTransportRecovery(storage, owner)) throw new Error("Check the original request before confirming another trip.");
  storage.setItem(transportRecoveryKey(owner), JSON.stringify({ quoteId }));
  if (readTransportRecovery(storage, owner) !== quoteId) throw new Error("The request reference could not be saved.");
}
export function clearTransportRecovery(storage: RecoveryStorage, owner: string, quoteId: string) {
  if (readTransportRecovery(storage, owner) !== quoteId) throw new Error("The original request reference changed.");
  storage.removeItem(transportRecoveryKey(owner));
  if (readTransportRecovery(storage, owner) !== null) throw new Error("The request reference could not be cleared.");
}
