import { createClient, type Session } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { createSecureSessionStorage } from "./secure-session-storage";

/**
 * The driver's session.
 *
 * Tokens go in the platform keystore, not AsyncStorage: a General's phone is a
 * work device that gets shared, lost and repaired, and an access token in plain
 * app storage is readable on a rooted or jailbroken handset.
 *
 * The server verifies every token with the auth service on each request, so a
 * revoked session stops working immediately rather than lasting until expiry.
 */

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "";

/** Platform keystore; chunk and purge credentials without retaining stale tails. */
const secureStorage = createSecureSessionStorage(SecureStore);

export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = supabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: Platform.OS === "web" ? undefined : secureStorage,
        autoRefreshToken: true,
        persistSession: true,
        // There is no URL to read a session out of in a native app.
        detectSessionInUrl: false,
      },
    })
  : null;

export async function currentSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

/** The token to put on an API request, refreshed if it is about to expire. */
export async function accessToken(): Promise<string | null> {
  const session = await currentSession();
  if (!session) return null;
  const expiresAt = (session.expires_at ?? 0) * 1000;
  if (expiresAt && expiresAt - Date.now() < 60_000 && supabase) {
    const { data } = await supabase.auth.refreshSession();
    return data.session?.access_token ?? session.access_token;
  }
  return session.access_token;
}

export async function signIn(email: string, password: string) {
  if (!supabase) throw new Error("Sign-in is not configured on this build");
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw new Error(error.message);
  if (!data.session) throw new Error("Check your email and confirm your account, then sign in again");
  return data.session;
}

export async function signOut() {
  if (!supabase) return;
  await supabase.auth.signOut();
}
