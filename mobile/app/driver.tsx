import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, AppState, Linking, Pressable, RefreshControl, ScrollView,
  StyleSheet, Switch, Text, TextInput, View,
} from "react-native";
import * as Notifications from "expo-notifications";
import { router, useFocusEffect } from "expo-router";
import { colors, fonts } from "../src/theme";
import { ApiError, driverApi, type DispatchVisibility, type DriverProfile, type Job } from "../src/driver-api";
import { currentSession, signIn, signOut } from "../src/session";
import { registerForPush, unregisterPush } from "../src/push";
import {
  currentPosition, prepareTracking, reconsiderBackground, sendFreshFix, startTracking, stopTracking, reportPosition, REPORT_INTERVAL_MS,
} from "../src/location";
import { BackgroundLocationDisclosure } from "../src/BackgroundLocationDisclosure";

/**
 * The General app.
 *
 * Everything a driver does here is a server decision: this screen proposes an
 * action and reports what the server said. It never guesses that a claim
 * succeeded, and it never shows an offer as live once its own deadline passes.
 */

const POLL_MS = 10_000;

/** The server's cents, as rand. Never a share this screen worked out itself. */
function rand(cents: number | undefined) {
  return `R ${((cents ?? 0) / 100).toFixed(2)}`;
}

type Earnings = Awaited<ReturnType<typeof driverApi.earnings>>["earnings"];

function secondsLeft(expiresAt?: string | null) {
  if (!expiresAt) return null;
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
}

export default function DriverScreen() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [dispatch, setDispatch] = useState<DispatchVisibility | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [feedReason, setFeedReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pushState, setPushState] = useState<string | null>(null);
  const [backgroundTracking, setBackgroundTracking] = useState(false);
  const [otp, setOtp] = useState<Record<string, string>>({});
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  /** Signed in, but not as a General: the server refused the job screen. */
  const [notGeneral, setNotGeneral] = useState(false);
  /** The last poll got no answer, so what dispatch said is no longer known. */
  const [stale, setStale] = useState(false);
  const [, setTick] = useState(0);
  const pushToken = useRef<string | null>(null);
  // The disclosure is asked from inside the go-online flow, which waits on the
  // General's answer before the system prompt can appear.
  const [disclosing, setDisclosing] = useState(false);
  const disclosureAnswer = useRef<((allow: boolean) => void) | null>(null);

  const active = driver?.bookings?.[0] ?? null;
  const online = driver?.status === "ONLINE" || driver?.status === "BUSY";
  const approved = driver?.approvalStatus === "APPROVED";

  const load = useCallback(async () => {
    try {
      const [me, feed] = await Promise.all([driverApi.me(), driverApi.jobs()]);
      setDriver(me.driver);
      setDispatch(me.dispatch ?? null);
      setJobs(feed.jobs ?? []);
      setFeedReason(feed.reason ?? null);
      setNotGeneral(false);
      setStale(false);
      setError(null);
    } catch (e) {
      // Signed out, or signed in as somebody who is not a General: nothing
      // the last General saw may stay on screen -- their job carries a
      // customer's name and number -- and nothing here may claim an
      // approval state for an account that has no driver profile at all.
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        setDriver(null);
        setDispatch(null);
        setJobs([]);
        setFeedReason(null);
        setEarnings(null);
        if (e.status === 401) setSignedIn(false);
        else setNotGeneral(true);
        return;
      }
      if (e instanceof ApiError && e.status === 0) setStale(true);
      setError(e instanceof Error ? e.message : "Could not load your account");
    }
  }, []);

  // Earnings change when a trip completes, not every poll, so they are read on
  // opening, on a pull and after a handover. A failure leaves the card out
  // rather than blocking the jobs, which matter more.
  const loadEarnings = useCallback(async () => {
    try {
      setEarnings((await driverApi.earnings()).earnings);
    } catch {
      setEarnings(null);
    }
  }, []);

  // On every visit, not only the first: signing in or out happens on Your
  // account while this screen stays mounted, and it used to keep showing
  // whatever it decided when it first opened.
  useFocusEffect(useCallback(() => {
    let cancelled = false;
    void (async () => {
      const session = await currentSession();
      if (cancelled) return;
      setSignedIn(Boolean(session));
      if (session) await Promise.all([load(), loadEarnings()]);
    })();
    return () => { cancelled = true; };
  }, [load, loadEarnings]));

  // Poll while signed in as a General. An offer countdown also needs a
  // per-second redraw. Somebody else's account is not asked every 10 s for
  // jobs it can never have; the next visit asks again.
  useEffect(() => {
    if (!signedIn || notGeneral) return;
    const poll = setInterval(() => void load(), POLL_MS);
    const clock = setInterval(() => setTick((t) => t + 1), 1000);
    return () => { clearInterval(poll); clearInterval(clock); };
  }, [signedIn, notGeneral, load]);

  // While the app is open and online, a fix on the clock. Without "Always"
  // location there is no background task at all, so the only report was the
  // one sent on going online: 90 s later dispatch stopped seeing the driver
  // while this screen still said "Online".
  useEffect(() => {
    // BUSY too: on a job is exactly when the customer watches the map and
    // the server checks the General is at the pickup and the door. Only
    // ONLINE used to count, so without "Always" location nothing was sent
    // for the whole job.
    if (!signedIn || (driver?.status !== "ONLINE" && driver?.status !== "BUSY")) return;
    const report = () => {
      if (AppState.currentState !== "active") return;
      void currentPosition().then(reportPosition).catch(() => undefined);
    };
    // One straight away too: a General who reopens the app after a break is
    // still "online" but invisible to dispatch until a fix arrives, and the
    // screen says so. Waiting for the first beat left them unseen for 20 s.
    if (AppState.currentState === "active") {
      void currentPosition().then(reportPosition).then(() => load()).catch(() => undefined);
    }
    const beat = setInterval(report, REPORT_INTERVAL_MS);
    return () => clearInterval(beat);
  }, [signedIn, driver?.status, load]);

  // A push about a new offer should refresh the list immediately.
  useEffect(() => {
    const received = Notifications.addNotificationReceivedListener(() => void load());
    const tapped = Notifications.addNotificationResponseReceivedListener(() => void load());
    return () => { received.remove(); tapped.remove(); };
  }, [load]);

  async function handleSignIn() {
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      setSignedIn(true);
      setPassword("");
      await Promise.all([load(), loadEarnings()]);
      const push = await registerForPush("driver");
      if (push.ok) {
        pushToken.current = push.token;
        setPushState(null);
      } else {
        setPushState(push.detail ?? "Push notifications are unavailable on this device");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    await stopTracking();
    // Whoever registered this phone, and in whichever launch: a General who
    // signed in on Your account never set pushToken here, and their offers
    // kept arriving after they signed out.
    await unregisterPush(pushToken.current ?? undefined);
    await signOut();
    setSignedIn(false);
    setDriver(null);
    setDispatch(null);
    setJobs([]);
    setEarnings(null);
  }

  function askBackground() {
    return new Promise<boolean>((resolve) => {
      disclosureAnswer.current = resolve;
      setDisclosing(true);
    });
  }

  function answerDisclosure(allow: boolean) {
    setDisclosing(false);
    disclosureAnswer.current?.(allow);
    disclosureAnswer.current = null;
  }

  async function toggleOnline(next: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (!next) {
        await stopTracking();
        await driverApi.setAvailability({ status: "OFFLINE" });
        await load();
        return;
      }

      const readiness = await prepareTracking(askBackground);
      if (!readiness.ok) {
        setError(readiness.detail);
        return;
      }
      setBackgroundTracking(readiness.background);

      // The server refuses ONLINE without a current fix, so send one with it.
      const coords = await currentPosition();
      const result = await driverApi.setAvailability({
        status: "ONLINE",
        currentLat: coords.latitude,
        currentLng: coords.longitude,
        accuracy: Math.max(0, Math.round(coords.accuracy ?? 0)),
      });
      if (result.notice) setNotice(result.notice);
      await startTracking(readiness.background);
      if (!readiness.background) {
        setNotice("Background location is off. You can stay online while this app is open, but when the screen is off or you switch apps your location stops updating and jobs may stop reaching you.");
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change your availability");
    } finally {
      setBusy(false);
    }
  }

  // Not now is not for good: this explains and asks again, the same way.
  async function allowBackground() {
    setBusy(true);
    setError(null);
    try {
      await reconsiderBackground();
      const readiness = await prepareTracking(askBackground);
      if (!readiness.ok) {
        setError(readiness.detail);
        return;
      }
      setBackgroundTracking(readiness.background);
      if (readiness.background) {
        await startTracking(true);
        setNotice(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not turn on background location");
    } finally {
      setBusy(false);
    }
  }

  async function act(job: Job, action: string) {
    setBusy(true);
    setError(null);
    try {
      const code = otp[job.id]?.trim();
      // Before, not after: the server checks these against a fresh position.
      if (action === "start" || action === "arrive" || action === "complete") await sendFreshFix();
      await driverApi.act(job.id, action, code || undefined);
      setOtp((o) => ({ ...o, [job.id]: "" }));
      await load();
      if (action === "complete") await loadEarnings();
    } catch (e) {
      const message = e instanceof Error ? e.message : "That action did not go through";
      setError(message);
      if (action === "accept") Alert.alert("Job not assigned", message);
    } finally {
      setBusy(false);
    }
  }

  if (signedIn === null) {
    return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  }

  if (!signedIn) {
    return (
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.h1}>General sign in</Text>
        <Text style={styles.sub}>Use the email and password from your NOWWW onboarding.</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          placeholder="Email"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          keyboardType="email-address"
          textContentType="emailAddress"
        />
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          placeholderTextColor={colors.muted}
          secureTextEntry
          textContentType="password"
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} style={styles.primary} onPress={() => void handleSignIn()} disabled={busy}>
          <Text style={styles.primaryText}>{busy ? "Signing in…" : "Sign in"}</Text>
        </Pressable>
      </ScrollView>
    );
  }

  if (notGeneral) {
    return (
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.h1}>Jobs are for Generals</Text>
        <View style={styles.card}>
          <Text style={styles.sub}>
            The account signed in on this phone is not a General’s, so there are no jobs to show.
            If you drive or deliver for NOWWW, sign out and sign in with your General account.
          </Text>
          <Pressable accessibilityRole="button" style={styles.primary} onPress={() => router.push("/account")}>
            <Text style={styles.primaryText}>Your account</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.scroll}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.primary}
          onRefresh={() => { setRefreshing(true); void Promise.all([load(), loadEarnings()]).finally(() => setRefreshing(false)); }}
        />
      }
    >
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.h1}>General</Text>
          <Text style={styles.sub}>
            {driver?.vehicle || "Vehicle"} · {driver?.status?.toLowerCase() || "…"}
          </Text>
        </View>
        <Pressable accessibilityRole="button" onPress={() => void handleSignOut()}>
          <Text style={styles.link}>Sign out</Text>
        </Pressable>
      </View>

      {/* Only once the profile has loaded: with no answer yet (or no signal)
          an approved General was told they were awaiting approval. */}
      {driver && !approved && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            {driver?.approvalStatus === "SUSPENDED"
              ? "Your account is suspended"
              : driver?.approvalStatus === "REJECTED"
                ? "Your application was not approved"
                : "Awaiting NOWWW approval"}
          </Text>
          <Text style={styles.sub}>
            {driver?.approvalNote || "You cannot go online or receive jobs until an operator approves your account."}
          </Text>
        </View>
      )}

      <View style={[styles.card, styles.row]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>{online ? "Online" : "Offline"}</Text>
          <Text style={styles.sub}>
            {online
              ? backgroundTracking
                ? "Sharing location while on a job, including with the screen off."
                : "Location only updates while this app is open."
              : "Go online to receive job offers."}
          </Text>
          {online && !backgroundTracking ? (
            <Pressable
              style={styles.inlineAction}
              onPress={() => void allowBackground()}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Allow location in the background"
            >
              <Text style={styles.link}>Allow background location</Text>
            </Pressable>
          ) : null}
        </View>
        <Switch
          accessibilityLabel="Online for jobs"
          value={online}
          disabled={busy || !approved || driver?.status === "BUSY"}
          onValueChange={(next) => void toggleOnline(next)}
          trackColor={{ true: colors.primary, false: colors.borderStrong }}
        />
      </View>

      {/* Dispatch's own answer, so "Online" can never quietly mean invisible. */}
      {dispatch && !stale && (online || dispatch.reason === "on_job") ? (
        <Text
          style={dispatch.visible || dispatch.reason === "on_job" ? styles.visible : styles.invisible}
          accessibilityLiveRegion="polite"
        >
          {dispatch.message}
        </Text>
      ) : null}
      {pushState ? <Text style={styles.warn}>{pushState}</Text> : null}
      {notice ? <Text style={styles.warn}>{notice}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {active ? (
        <View style={styles.card}>
          <View style={styles.row}>
            <Text style={[styles.cardTitle, styles.grow]}>Current job · {String(active.status ?? "").toLowerCase().replace("_", " ")}</Text>
            <View style={styles.earn}>
              <Text style={styles.earnAmount}>{rand(active.earnCents)}</Text>
              <Text style={styles.small}>you earn</Text>
            </View>
          </View>
          {active.store ? <Text style={styles.sub}>Collect from {active.store}</Text> : null}
          {/* The customer's name and number arrive with the assignment, for
              the handover, and only for the General holding the job. */}
          {active.user?.name ? (
            <Text style={styles.sub}>
              {active.user.name}
              {active.user.phone ? " · " : ""}
              {active.user.phone ? (
                <Text
                  style={styles.link}
                  onPress={() => void Linking.openURL(`tel:${active.user?.phone}`)}
                  accessibilityRole="link"
                  accessibilityLabel={`Call ${active.user.name}`}
                >
                  {active.user.phone}
                </Text>
              ) : null}
            </Text>
          ) : null}
          <Text style={styles.sub}>Pickup: {active.pickup?.address || "—"}</Text>
          <Text style={styles.sub}>Destination: {active.dropoff?.address || "—"}</Text>
          {(active.status === "ASSIGNED" || active.status === "ARRIVED") && (
            <TextInput
              style={styles.input}
              value={otp[active.id] ?? ""}
              onChangeText={(v) => setOtp((o) => ({ ...o, [active.id]: v.replace(/\D/g, "").slice(0, 6) }))}
              placeholder={active.status === "ASSIGNED" ? "Pickup code" : "Delivery code"}
              placeholderTextColor={colors.muted}
              keyboardType="number-pad"
            />
          )}
          <View style={styles.actions}>
            {active.status === "ASSIGNED" && (
              <>
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} style={styles.primary} onPress={() => void act(active, "start")} disabled={busy}>
                  <Text style={styles.primaryText}>Confirm pickup</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} style={styles.secondary} onPress={() => void act(active, "cancel")} disabled={busy}>
                  <Text style={styles.secondaryText}>Release job</Text>
                </Pressable>
              </>
            )}
            {active.status === "IN_PROGRESS" && (
              <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} style={styles.primary} onPress={() => void act(active, "arrive")} disabled={busy}>
                <Text style={styles.primaryText}>I have arrived</Text>
              </Pressable>
            )}
            {active.status === "ARRIVED" && (
              <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} style={styles.primary} onPress={() => void act(active, "complete")} disabled={busy}>
                <Text style={styles.primaryText}>Complete handover</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : null}

      {earnings ? (
        <View style={[styles.card, styles.row]}>
          <View style={styles.grow}>
            <Text style={styles.small}>Today · {earnings.today.trips} {earnings.today.trips === 1 ? "trip" : "trips"}</Text>
            <Text style={styles.earnAmount}>R {earnings.today.net.toFixed(2)}</Text>
          </View>
          <View style={styles.grow}>
            <Text style={styles.small}>Last 7 days · {earnings.week.trips} {earnings.week.trips === 1 ? "trip" : "trips"}</Text>
            <Text style={styles.earnAmount}>R {earnings.week.net.toFixed(2)}</Text>
          </View>
        </View>
      ) : null}

      <Text style={styles.h2}>Offers</Text>
      {feedReason ? <Text style={styles.sub}>{feedReason}</Text> : null}
      {!feedReason && jobs.length === 0 ? (
        <Text style={styles.sub}>No jobs available right now.</Text>
      ) : null}

      {jobs.map((job) => {
        const left = secondsLeft(job.offer?.expiresAt);
        // An offer whose deadline has passed is not live, whatever the last
        // poll said, so it is never counted down past zero.
        const lapsed = left !== null && left <= 0;
        // Only an explicit false: the server always sends it, and a missing
        // field from an older server should not lock every job.
        const offeredElsewhere = job.claimable === false;
        return (
          <View key={job.id} style={styles.card}>
            {/* Before accepting: where to collect, the area it goes to, how far
                and what this General earns. The customer's name and exact
                address come with the job once it is theirs (lib/driver-view.ts). */}
            <View style={styles.row}>
              <Text style={[styles.cardTitle, styles.grow]}>
                {job.store ?? (job.type === "RIDE" ? "Ride" : "Delivery")}
              </Text>
              <View style={styles.earn}>
                <Text style={styles.earnAmount}>{rand(job.earnCents)}</Text>
                <Text style={styles.small}>you earn</Text>
              </View>
            </View>
            <Text style={styles.sub}>
              {job.pickup?.address || "Pickup"} → {job.dropoffArea || "Nearby"}
              {typeof job.tripKm === "number" ? ` · ${job.tripKm} km` : ""}
            </Text>
            {job.offer ? (
              <Text style={styles.countdown} accessibilityRole="timer" accessibilityLiveRegion="polite">
                Offered to you · {lapsed ? "expiring" : `${left}s to accept`}
              </Text>
            ) : null}
            {offeredElsewhere ? (
              <Text style={styles.sub}>Offered to another General first. It comes to you if they pass.</Text>
            ) : null}
            <View style={styles.actions}>
              {job.offer ? (
                <Pressable style={styles.secondary} onPress={() => void act(job, "decline")} disabled={busy} accessibilityRole="button">
                  <Text style={styles.secondaryText}>Decline</Text>
                </Pressable>
              ) : null}
              <Pressable
                style={[styles.primary, offeredElsewhere || busy || !online ? styles.disabled : null]}
                onPress={() => void act(job, "accept")}
                disabled={busy || offeredElsewhere || !online}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy || offeredElsewhere || !online }}
              >
                <Text style={styles.primaryText}>Accept</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
      <BackgroundLocationDisclosure visible={disclosing} onAnswer={answerDisclosure} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg },
  scroll: { padding: 20, gap: 12, backgroundColor: colors.bg, flexGrow: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  h1: { color: colors.text, fontSize: 26, fontFamily: fonts.bold },
  h2: { color: colors.text, fontSize: 18, marginTop: 8, fontFamily: fonts.semibold },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  link: { color: colors.primary, fontSize: 14, fontFamily: fonts.semibold },
  card: { backgroundColor: colors.surface, borderRadius: 16, padding: 16, gap: 6, borderWidth: 1, borderColor: colors.border },
  cardTitle: { color: colors.text, fontSize: 16, fontFamily: fonts.semibold },
  countdown: { color: colors.warning, fontSize: 14, fontFamily: fonts.semibold },
  grow: { flex: 1 },
  earn: { alignItems: "flex-end" },
  earnAmount: { color: colors.primary, fontSize: 17, fontFamily: fonts.bold },
  small: { color: colors.muted, fontSize: 12, fontFamily: fonts.regular },
  input: {
    backgroundColor: colors.bg, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
    color: colors.text, borderWidth: 1, borderColor: colors.border, marginTop: 8,
    fontFamily: fonts.regular,
  },
  actions: { flexDirection: "row", gap: 10, marginTop: 10, flexWrap: "wrap" },
  primary: { backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 14 },
  primaryText: { color: colors.onPrimary, fontFamily: fonts.bold },
  secondary: { borderRadius: 12, paddingHorizontal: 18, paddingVertical: 14, borderWidth: 1, borderColor: colors.borderStrong },
  secondaryText: { color: colors.text, fontFamily: fonts.semibold },
  disabled: { opacity: 0.4 },
  inlineAction: { minHeight: 48, justifyContent: "center", alignSelf: "flex-start" },
  error: { color: colors.danger, fontSize: 14, fontFamily: fonts.regular },
  warn: { color: colors.warning, fontSize: 14, fontFamily: fonts.regular },
  visible: { color: colors.primary, fontSize: 14, fontFamily: fonts.regular },
  invisible: { color: colors.warning, fontSize: 15, fontFamily: fonts.semibold },
});
