import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { awaitWithSignal, requestSignal } from "./request-signal";

export type NoahRecoveryMarker = { quoteId: string };
export type NativeRecoveryKind = "commerce" | "transport";
export const validRecoveryId = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9_-]{1,160}$/i.test(value);
const pending = new Map<string, Promise<void>>();
function keyFor(owner: string,kind:NativeRecoveryKind) {
  if (!validRecoveryId(owner)) throw new Error("The signed-in account could not be verified.");
  return (kind==="commerce"?"noah.pending.":"transport.pending.")+owner;
}
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
async function read(key: string): Promise<NoahRecoveryMarker | null> {
  const value = Platform.OS === "web" ? localStorage.getItem(key) : await SecureStore.getItemAsync(key, options);
  if (value === null) return null;
  const marker = JSON.parse(value) as NoahRecoveryMarker;
  if (!marker || typeof marker!=="object" || Array.isArray(marker) || !validRecoveryId(marker.quoteId) || Object.keys(marker).length!==1) throw new Error("The saved recovery reference could not be read.");
  return { quoteId: marker.quoteId };
}
function assertCurrent(current:()=>boolean){if(!current())throw new Error("The original account or screen changed.");}
/** Native callers serialize in this process, even if a caller's wait expires.
 * RN-web uses an origin Web Lock as well; a browser without it fails closed. */
async function forOwner<T>(owner: string,kind:NativeRecoveryKind,action: (key: string) => Promise<T>): Promise<T> {
  const key = keyFor(owner,kind);
  const deadline = requestSignal();
  const operation = (pending.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    if(deadline.signal.aborted)throw new Error("Recovery storage timed out.");
    if(Platform.OS==="web"){
      if(!navigator.locks)throw new Error("This browser cannot safely recover a request.");
      return await navigator.locks.request(key,()=>{if(deadline.signal.aborted)throw new Error("Recovery storage timed out.");return action(key);});
    }
    return action(key);
  });
  const settled = operation.then(() => undefined, () => undefined);
  pending.set(key, settled);
  void settled.then(() => { if (pending.get(key) === settled) pending.delete(key); });
  try { return await awaitWithSignal(operation, deadline.signal); }
  finally { deadline.dispose(); }
}
export async function loadNativeRecovery(owner: string,kind:NativeRecoveryKind): Promise<NoahRecoveryMarker | null> {
  return forOwner(owner,kind,read);
}
/** Never acquire again while ANY marker exists, even for the same quote.
 * Save only an opaque ID and verify exact write-readback before confirming. */
export async function reserveNativeRecovery(owner: string,kind:NativeRecoveryKind,quoteId: string,current:()=>boolean): Promise<{acquired:boolean;marker:NoahRecoveryMarker}> {
  if (!validRecoveryId(quoteId)) throw new Error("The quote has no recovery reference. Price again.");
  return forOwner(owner,kind,async key => {
    assertCurrent(current);
    const existing = await read(key);
    assertCurrent(current);
    if(existing)return {acquired:false,marker:existing};
    const marker={quoteId};const value = JSON.stringify(marker);
    if (Platform.OS === "web") localStorage.setItem(key, value);
    else await SecureStore.setItemAsync(key, value, options);
    const saved=await read(key);
    assertCurrent(current);
    if(saved?.quoteId!==quoteId)throw new Error("The recovery reference was not saved.");
    return {acquired:true,marker};
  });
}
/** Only an exact verified outcome can retire this reference. */
export async function clearNativeRecovery(owner: string,kind:NativeRecoveryKind,quoteId: string,current:()=>boolean): Promise<void> {
  return forOwner(owner,kind,async key => {
    assertCurrent(current);
    const existing = await read(key);
    assertCurrent(current);
    if (existing?.quoteId !== quoteId) throw new Error("The original recovery reference changed.");
    if (Platform.OS === "web") localStorage.removeItem(key);
    else await SecureStore.deleteItemAsync(key, options);
    if(await read(key)!==null)throw new Error("The recovery reference was not cleared.");
    assertCurrent(current);
  });
}
