import { useCallback, useState } from "react";
import {
  View, Text, TextInput, Pressable, StyleSheet,
  ActivityIndicator, ScrollView, RefreshControl,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { colors, fonts } from "../src/theme";
import { currentSession, signIn, signOut, supabaseConfigured } from "../src/session";
import { whoAmI } from "../src/api";
import { registerForPush, unregisterPush, type PushAudience } from "../src/push";
import { stopTracking } from "../src/location";

/** Which kind of device this is registered as, from the server's role. */
function audienceFor(role: string | undefined): PushAudience {
  return role === "DRIVER" ? "driver" : role === "VENDOR" ? "merchant" : "customer";
}

/**
 * The role in the words the rest of the app uses. The badge showed the
 * server's enum, so a store owner read "VENDOR" and a General "DRIVER".
 */
function roleLabel(role: string | undefined) {
  switch (role) {
    case "VENDOR": return "Store owner";
    case "DRIVER": return "General";
    case "ADMIN": return "NOWWW operator";
    default: return null;
  }
}

/**
 * Signing in, on the customer side.
 *
 * There was no way to do this. `signIn` existed only inside the General's
 * screen, so a customer opening this app was never authenticated and every
 * screen that needs a session -- orders, tracking, messages -- was asking the
 * API as a stranger. Building anything else on top of that would have been
 * building on sand.
 *
 * PASSWORD ONLY, DELIBERATELY, AND IT SAYS SO. The web's main route is a magic
 * link, which returns to a browser rather than into this app; making that land
 * here needs a deep link scheme and an app-side callback, and half-wiring it
 * would produce a link that silently opens the wrong place. So this offers the
 * route that works today and names the one that does not, rather than
 * presenting a button that fails.
 */

type Profile = { name?: string; email?: string; role?: string } | null;

export default function AccountScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [profile, setProfile] = useState<Profile>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<Profile> => {
    setRefreshing(true);
    try {
      const session = await currentSession();
      setSignedIn(Boolean(session));
      if (!session) { setProfile(null); return null; }
      // The server decides who this token belongs to. Nothing about the
      // account is read from the token here. /api/me, because it reads the
      // app's bearer token; the auth sync route reads only a browser's cookies and
      // answered every app sign-in with 401, so the screen never knew the
      // person's name or role and a store's or General's phone was
      // registered for push as a customer's.
      const { user } = await whoAmI();
      const signedInAs = { name: user.name ?? undefined, email: user.email ?? undefined, role: user.role };
      setProfile(signedInAs);
      return signedInAs;
    } catch {
      // A failure to load the profile is not a failure to be signed in.
      setProfile(null);
      return null;
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function handleSignIn() {
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim().toLowerCase(), password);
      setPassword("");
      const signedInAs = await load();
      // Order updates, a store's paid orders and a General's offers all arrive
      // by push. Asked after signing in, so the device is tied to this account;
      // a refusal or a simulator is not a sign-in failure.
      void registerForPush(audienceFor(signedInAs?.role)).catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      // Before the session goes: retiring the device needs it, and a phone
      // handed on must stop showing this person's updates.
      await unregisterPush();
      // A General's location task outlives the job screen. Signing out here
      // used to leave it running, so the phone kept sending the position of
      // somebody who was no longer signed in.
      await stopTracking().catch(() => undefined);
      await signOut();
      setSignedIn(false);
      setProfile(null);
    } finally {
      setBusy(false);
    }
  }

  if (!supabaseConfigured) {
    return (
      <View style={styles.root}>
        <View style={styles.card}>
          <Text style={styles.heading}>Sign-in is not set up</Text>
          <Text style={styles.muted}>
            This build has no Supabase keys, so there is nothing to sign in to. Set
            EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY and rebuild.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} tintColor={colors.primary} />}
    >
      {signedIn ? (
        <View style={styles.card}>
          <Text style={styles.heading}>{profile?.name || "Your account"}</Text>
          {profile?.email ? <Text style={styles.muted}>{profile.email}</Text> : null}
          {roleLabel(profile?.role) ? (
            <Text style={styles.badge}>{roleLabel(profile?.role)}</Text>
          ) : null}
          <Pressable
            style={[styles.button, styles.secondary]}
            onPress={() => router.push("/rewards")}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryLabel}>Your credit</Text>
          </Pressable>

          <Pressable
            style={[styles.button, styles.secondary]}
            onPress={() => router.push("/support")}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryLabel}>Support</Text>
          </Pressable>

          <Pressable
            style={[styles.button, styles.secondary]}
            onPress={() => router.push("/privacy")}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryLabel}>Privacy</Text>
          </Pressable>

          {profile?.role === "VENDOR" ? (
            <Pressable
              style={[styles.button, styles.secondary]}
              onPress={() => router.push("/merchant")}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryLabel}>Your shop</Text>
            </Pressable>
          ) : null}

          {/* The job screen belongs to Generals. It left the tab bar because a
              customer seeing a tab for it is confusing, so this is the way in. */}
          {profile?.role === "DRIVER" ? (
            <Pressable
              style={[styles.button, styles.secondary]}
              onPress={() => router.push("/driver")}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryLabel}>Your jobs</Text>
            </Pressable>
          ) : null}

          {/* Only applicants have documents to submit, so only they are sent
              there. A customer being offered an ID upload would be alarming. */}
          {profile?.role === "DRIVER" || profile?.role === "VENDOR" ? (
            <Pressable
              style={[styles.button, styles.secondary]}
              onPress={() => router.push("/documents")}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryLabel}>Your documents</Text>
            </Pressable>
          ) : null}

          <Pressable
            style={[styles.button, styles.secondary]}
            onPress={() => void handleSignOut()}
            disabled={busy}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryLabel}>{busy ? "Signing out…" : "Sign out"}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.heading}>Sign in</Text>

          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholder="you@example.com"
            placeholderTextColor={colors.muted}
            accessibilityLabel="Email address"
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            placeholder="Your password"
            placeholderTextColor={colors.muted}
            accessibilityLabel="Password"
          />

          {error ? (
            // Announced rather than only shown: a message that appears without
            // the screen moving is invisible to a screen reader.
            <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
              {error}
            </Text>
          ) : null}

          <Pressable
            style={[styles.button, busy && styles.buttonBusy]}
            onPress={() => void handleSignIn()}
            disabled={busy || !email.trim() || !password}
            accessibilityRole="button"
          >
            {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonLabel}>Sign in</Text>}
          </Pressable>

          <Pressable
            style={[styles.button, styles.secondary]}
            onPress={() => router.push("/join")}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryLabel}>Create an account</Text>
          </Pressable>

          <Text style={styles.note}>
            Signing in with a magic link is not available in the app yet — it opens
            in a browser. Use your password here, or set one on nowww.co.za if your
            account was created with a link.
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 16 },
  card: {
    backgroundColor: colors.surface, borderRadius: 16, padding: 20, gap: 10,
    borderWidth: 1, borderColor: colors.border,
  },
  heading: { color: colors.text, fontSize: 22, fontFamily: fonts.bold },
  label: { color: colors.muted, fontSize: 13, marginTop: 6, fontFamily: fonts.regular },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  badge: {
    color: colors.primary, fontSize: 12, letterSpacing: 1, textTransform: "uppercase",
    fontFamily: fonts.bold,
  },
  input: {
    backgroundColor: colors.surfaceElevated, color: colors.text,
    borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
    borderWidth: 1, borderColor: colors.border, fontSize: 16,
    // 48 is the smallest comfortable touch target; below it people miss.
    minHeight: 48,
    fontFamily: fonts.regular,
  },
  button: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14,
    alignItems: "center", justifyContent: "center", marginTop: 14, minHeight: 48,
  },
  buttonBusy: { opacity: 0.7 },
  buttonLabel: { color: colors.onPrimary, fontSize: 16, fontFamily: fonts.bold },
  secondary: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.border },
  secondaryLabel: { color: colors.text, fontSize: 16, fontFamily: fonts.semibold },
  error: { color: colors.danger, fontSize: 14, marginTop: 10, fontFamily: fonts.regular },
  note: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 12, fontFamily: fonts.regular },
});
