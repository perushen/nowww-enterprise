import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { awaitWithSignal, requestSignal } from "./request-signal";

export type RideRecoveryMarker = { quoteId: string };
const validId = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9-]{1,100}$/i.test(value);
const pending = new Map<string, Promise<void>>();
function keyFor(owner: string) {
  if (!validId(owner)) throw new Error("The signed-in account could not be verified.");
  return `ride.pending.${owner}`;
}
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
async function read(key: string): Promise<RideRecoveryMarker | null> {
  const value = Platform.OS === "web" ? localStorage.getItem(key) : await SecureStore.getItemAsync(key, options);
  if (value === null) return null;
  const marker = JSON.parse(value) as RideRecoveryMarker;
  if (!marker || !validId(marker.quoteId) || Object.keys(marker).some(field => field !== "quoteId")) throw new Error("The saved recovery reference could not be read.");
  return { quoteId: marker.quoteId };
}
/** Serialize ride storage operations. A timed-out native storage operation
 * keeps its queue until it really settles; a late delete cannot overtake a save. */
async function forOwner<T>(owner: string, action: (key: string) => Promise<T>): Promise<T> {
  const key = keyFor(owner);
  const operation = (pending.get(key) ?? Promise.resolve()).catch(() => undefined).then(() => action(key));
  const settled = operation.then(() => undefined, () => undefined);
  pending.set(key, settled);
  void settled.then(() => { if (pending.get(key) === settled) pending.delete(key); });
  const deadline = requestSignal();
  try { return await awaitWithSignal(operation, deadline.signal); }
  finally { deadline.dispose(); }
}
export async function loadRideRecovery(owner: string): Promise<RideRecoveryMarker | null> {
  return forOwner(owner, read);
}
/** Value contains only the opaque quote ID, never a signed token or customer data.
 * A different unresolved request must be checked before any new confirmation. */
export async function saveRideRecovery(owner: string, quoteId: string): Promise<RideRecoveryMarker> {
  if (!validId(quoteId)) throw new Error("The quote has no recovery reference. Get a new fare before confirming.");
  return forOwner(owner, async key => {
    const existing = await read(key);
    if (existing && existing.quoteId !== quoteId) return existing;
    const value = JSON.stringify({ quoteId });
    if (Platform.OS === "web") localStorage.setItem(key, value);
    else await SecureStore.setItemAsync(key, value, options);
    if ((await read(key))?.quoteId !== quoteId) throw new Error("The ride recovery reference could not be saved.");
    return { quoteId };
  });
}
/** Clear only the exact request that an authoritative response resolved. */
export async function clearRideRecovery(owner: string, quoteId: string): Promise<void> {
  return forOwner(owner, async key => {
    const existing = await read(key);
    if (!existing) return;
    if (existing.quoteId !== quoteId) throw new Error("A different pending request still needs checking.");
    if (Platform.OS === "web") localStorage.removeItem(key);
    else await SecureStore.deleteItemAsync(key, options);
    if (await read(key)) throw new Error("The ride recovery reference could not be cleared.");
  });
}
