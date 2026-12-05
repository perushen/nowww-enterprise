import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { ApiError, request } from "../src/request";
import { currentSession, supabase } from "../src/session";
import { colors, fonts } from "../src/theme";

const ENDPOINT = "/api/me/account-deletion";
const POLICY = "https://nowww.co.za/privacy";
const STATE: Record<string, string> = {
  OPEN: "Received", IN_PROGRESS: "Under review", WAITING_ON_CUSTOMER: "Needs your reply",
  RESOLVED: "Reviewed", CLOSED: "Closed",
};

type DeletionRequest = { reference: string; status: string; createdAt: string };
type Result = { request: DeletionRequest | null };
type SessionState = "checking" | "signed-out" | "signed-in";

function valid(result: Result | null): result is Result {
  if (!result || typeof result !== "object" || !("request" in result)) return false;
  const row = result.request;
  return row === null || (!!row && typeof row.reference === "string" &&
    /^NW-[A-Z2-9]{6}$/.test(row.reference) && typeof row.createdAt === "string" && typeof row.status === "string" && Object.hasOwn(STATE, row.status));
}

export default function PrivacyScreen() {
  const [sessionState, setSessionState] = useState<SessionState>("checking");
  const [activeRequest, setActiveRequest] = useState<DeletionRequest | null>(null);
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const subject = useRef<string | null>(null);
  const inFlight = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setChecked(false);
    setConfirming(false);
    setActiveRequest(null);
    setError(null);
    setBusy(false);
    submitting.current = false;
    setSessionState("checking");
    try {
      const session = await currentSession();
      if (controller.signal.aborted) return;
      subject.current = session?.user.id ?? null;
      setSessionState(session ? "signed-in" : "signed-out");
      if (!session) return;
      const result = await request<Result>(ENDPOINT, {
        headers: { Authorization: `Bearer ${session.access_token}` }, signal: controller.signal,
      });
      if (!valid(result)) throw new Error("Could not check the request status.");
      if (!controller.signal.aborted) {
        setActiveRequest(result.request);
        setChecked(true);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setSessionState(err instanceof ApiError && err.status === 401 ? "signed-out" : "signed-in");
      setError("Could not check your deletion request. Retry, or sign in again if your session has expired.");
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
    let reload: ReturnType<typeof setTimeout> | undefined;
    const handler = supabase?.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id ?? null;
      if (next === subject.current) return;
      // Clear the outgoing account immediately, then read the new session
      // outside the Supabase auth callback and its session lock.
      inFlight.current?.abort();
      subject.current = null;
      setActiveRequest(null);
      setChecked(false);
      setConfirming(false);
      setSessionState("checking");
      if (reload !== undefined) clearTimeout(reload);
      reload = setTimeout(() => { void load(); }, 0);
    });
    return () => {
      handler?.data.subscription.unsubscribe();
      if (reload !== undefined) clearTimeout(reload);
      inFlight.current?.abort();
      subject.current = null;
    };
  }, [load]));

  async function submit() {
    if (!checked || !confirming || submitting.current || !subject.current) return;
    const reviewedSubject = subject.current;
    const controller = inFlight.current;
    if (!controller) return;
    // Lock synchronously, before a second tap can enter the asynchronous path.
    submitting.current = true;
    setConfirming(false);
    setBusy(true);
    try {
      const session = await currentSession();
      if (controller.signal.aborted) return;
      if (!session || session.user.id !== reviewedSubject) { await load(); return; }
      // Bind to the session the person reviewed, not to an account that might
      // replace it in the device store while the shared request helper awaits.
      const result = await request<Result>(ENDPOINT, {
        method: "POST", body: JSON.stringify({ confirmed: true }),
        headers: { Authorization: `Bearer ${session.access_token}` }, signal: controller.signal,
      });
      if (!valid(result) || !result.request) throw new Error("No request receipt.");
      if (!controller.signal.aborted) setActiveRequest(result.request);
    } catch {
      if (controller.signal.aborted) return;
      setChecked(false);
      setError("We could not confirm the request. Check its status before trying again.");
    } finally {
      if (!controller.signal.aborted) { submitting.current = false; setBusy(false); }
    }
  }

  const pending = activeRequest && ["OPEN", "IN_PROGRESS", "WAITING_ON_CUSTOMER"].includes(activeRequest.status);

  return <ScrollView style={styles.root} contentContainerStyle={styles.content}>
    <Text style={styles.title} accessibilityRole="header">Privacy</Text>
    <Pressable accessibilityRole="link" style={styles.button}
      onPress={() => void Linking.openURL(POLICY).catch(() => setError("Could not open the privacy policy. Visit nowww.co.za/privacy."))}>
      <Text style={styles.label}>Read the privacy policy</Text>
    </Pressable>
    <View style={styles.card}>
      <Text style={styles.heading} accessibilityRole="header">Delete account</Text>
      <Text style={styles.text}>Request permanent deletion of your NOWWW account and associated personal data. Some records may need to be retained for legal, financial or dispute-resolution reasons.</Text>
      <Text style={styles.text}>Submitting a request does not immediately delete your account. You can follow the request under Support. There is no need to send identity documents or payment details here.</Text>
      {sessionState === "checking" || busy ? <ActivityIndicator color={colors.primary} accessibilityLabel="Checking request" /> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {activeRequest ? <>
        <Text style={styles.receipt} accessibilityLiveRegion="polite">Request {activeRequest.reference} · {STATE[activeRequest.status] ?? "Check in Support"}</Text>
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.push("/support")}>
          <Text style={styles.label}>Open Support</Text>
        </Pressable>
      </> : null}
      {sessionState === "signed-out" ? <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.navigate("/account")}>
        <Text style={styles.label}>Sign in to request deletion</Text>
      </Pressable> : null}
      {sessionState === "signed-in" && !checked && error && !busy ? <Pressable accessibilityRole="button" style={styles.button} onPress={() => void load()}>
        <Text style={styles.label}>Check request status</Text>
      </Pressable> : null}
      {sessionState === "signed-in" && checked && !pending && !busy ? (confirming ? <>
        <Text style={styles.text}>Submit a deletion request for the account currently signed in?</Text>
        <Pressable accessibilityRole="button" style={[styles.button, styles.danger]} onPress={() => void submit()}>
          <Text style={styles.error}>Submit deletion request</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => setConfirming(false)}>
          <Text style={styles.label}>Cancel</Text>
        </Pressable>
      </> : <Pressable accessibilityRole="button" style={[styles.button, styles.danger]} onPress={() => setConfirming(true)}>
        <Text style={styles.error}>Request account deletion</Text>
      </Pressable>) : null}
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 18, paddingBottom: 40, gap: 14 },
  card: { padding: 18, borderRadius: 18, gap: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 28 },
  heading: { color: colors.text, fontFamily: fonts.bold, fontSize: 21 },
  text: { color: colors.text, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  button: { minHeight: 48, justifyContent: "center", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  label: { color: colors.primary, fontFamily: fonts.semibold, fontSize: 15 },
  danger: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder },
  error: { color: colors.danger, fontFamily: fonts.semibold, fontSize: 15 },
  receipt: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
});
