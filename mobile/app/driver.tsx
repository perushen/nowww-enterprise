import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, AppState, Linking, Pressable, RefreshControl, ScrollView,
  StyleSheet, Switch, Text, TextInput, View,
} from "react-native";
import * as Notifications from "expo-notifications";
import { router, useFocusEffect } from "expo-router";
import { colors, fonts } from "../src/theme";
import { ApiError, driverApi, type DispatchVisibility, type DriverProfile, type Job } from "../src/driver-api";
import { signIn, signOut } from "../src/session";
import { registerForPush, unregisterPush } from "../src/push";
import {
  currentPosition, prepareTracking, reconsiderBackground, sendFreshFix, startTracking, stopTracking, reportPosition, REPORT_INTERVAL_MS,
} from "../src/location";
import { useDashboardPoll } from "../src/use-dashboard-poll";
import { BackgroundLocationDisclosure } from "../src/BackgroundLocationDisclosure";

/**
 * The General app.
 *
 * Everything a driver does here is a server decision: this screen proposes an
 * action and reports what the server said. It never guesses that a claim
 * succeeded, and it never shows an offer as live once its own deadline passes.
 */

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
  const [syncError, setSyncError] = useState<string | null>(null);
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
  const accountId = useRef<string | null>(null);
  const generalVerified = useRef(false);
  const focus = useRef({ active: false, revision: 0 });
  // The disclosure is asked from inside the go-online flow, which waits on the
  // General's answer before the system prompt can appear.
  const [disclosing, setDisclosing] = useState(false);
  const disclosureAnswer = useRef<((allow: boolean) => void) | null>(null);

  const active = driver?.bookings?.[0] ?? null;
  const online = driver?.status === "ONLINE" || driver?.status === "BUSY";
  const approved = driver?.approvalStatus === "APPROVED";

  const resetAccount = useCallback((present: boolean, accountChanged: boolean, id: string | null) => {
    accountId.current = id; generalVerified.current = false;
    setDriver(null); setDispatch(null); setJobs([]); setFeedReason(null); setEarnings(null);
    setOtp({}); setError(null); setSyncError(null); setNotice(null); setNotGeneral(false);
    setStale(false); setBusy(false); setRefreshing(false); setSignedIn(present);
    setPassword(""); setPushState(null);
    disclosureAnswer.current?.(false); disclosureAnswer.current = null; setDisclosing(false);
    if (accountChanged) {
      setBackgroundTracking(false);
      return stopTracking().catch(() => {
        setSyncError("Could not stop the previous account's location tracking. Restart the app before going online.");
        throw new Error("Location tracking retirement failed");
      });
    }
  }, []);

  const load = useCallback(async (signal: AbortSignal, current: () => boolean) => {
    try {
      const results = await Promise.allSettled([driverApi.me(signal), driverApi.jobs(signal), driverApi.earnings(signal)]);
      if (!current()) return;
      const [me, feed, money] = results;
      const denied = results.find((r) => r.status === "rejected" && r.reason instanceof ApiError && (r.reason.status === 401 || r.reason.status === 403));
      if (denied?.status === "rejected") {
        const e = denied.reason as ApiError;
        if (e.status === 401 || e.status === 403) {
          // Never retain a previous General's customer, codes or earnings.
          setDriver(null); setDispatch(null); setJobs([]); setFeedReason(null); setEarnings(null);
          generalVerified.current = false;
          setOtp({}); setError(null); setNotice(null); setSyncError(null); setStale(false);
          if (e.status === 401) setSignedIn(false); else setNotGeneral(true);
          return;
        }
      }
      const failures: string[] = [];
      if (me.status === "fulfilled") {
        generalVerified.current = true;
        setDriver(me.value.driver); setDispatch(me.value.dispatch ?? null);
        setNotGeneral(false); setSignedIn(true);
      } else failures.push("Your profile and dispatch status could not update.");
      if (feed.status === "fulfilled") {
        setJobs(feed.value.jobs ?? []); setFeedReason(feed.value.reason ?? null);
      } else failures.push("Job offers could not update.");
      if (money.status === "fulfilled") setEarnings(money.value.earnings);
      else failures.push("Earnings could not update.");
      setStale(me.status === "rejected" || feed.status === "rejected");
      setSyncError(failures.length ? `${failures.join(" ")} Some information may be out of date.` : null);
    } catch {
      if (current()) { setStale(true); setSyncError("Dashboard updates are unavailable. Check your connection and retry."); }
    }
  }, []);
  const sync = useDashboardPoll(load, resetAccount);
  const refresh = sync.refresh;

  // A clock only while focused: the poll hook also stops on blur/unmount.
  useFocusEffect(useCallback(() => {
    let cancelled = false;
    focus.current = { active: true, revision: focus.current.revision + 1 };
    const clock = setInterval(() => { if (!cancelled) setTick((t) => t + 1); }, 1000);
    return () => {
      cancelled = true; clearInterval(clock);
      focus.current = { active: false, revision: focus.current.revision + 1 };
      disclosureAnswer.current?.(false); disclosureAnswer.current = null;
    };
  }, []));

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
      const scope = sync.capture();
      void currentPosition().then((fix) => scope.current() ? reportPosition(fix, scope.signal) : false).catch(() => undefined);
    };
    // One straight away too: a General who reopens the app after a break is
    // still "online" but invisible to dispatch until a fix arrives, and the
    // screen says so. Waiting for the first beat left them unseen for 20 s.
    if (AppState.currentState === "active") {
      const scope = sync.capture();
      void currentPosition().then((fix) => scope.current() ? reportPosition(fix, scope.signal) : false).then(() => { if (scope.current()) return refresh(); }).catch(() => undefined);
    }
    const beat = setInterval(report, REPORT_INTERVAL_MS);
    return () => clearInterval(beat);
  }, [signedIn, driver?.status, refresh, sync]);

  // A push about a new offer should refresh the list immediately.
  useEffect(() => {
    const received = Notifications.addNotificationReceivedListener(() => void refresh());
    const tapped = Notifications.addNotificationResponseReceivedListener(() => void refresh());
    return () => { received.remove(); tapped.remove(); };
  }, [refresh]);

  async function handleSignIn() {
    const opening = sync.capture();
    const revision = focus.current.revision;
    const stillFocused = () => focus.current.active && focus.current.revision === revision;
    if (!opening.current() || busy) return;
    setBusy(true); setError(null);
    let scope = opening;
    try {
      const session = await signIn(email, password);
      if (!stillFocused()) return;
      await sync.whenReady();
      // Auth initialization retires the anonymous generation. Capture the
      // signed-in screen only after its callback has cleared the old panels.
      scope = sync.capture();
      if (!stillFocused() || !scope.current() || accountId.current !== session.user.id || !generalVerified.current) return;
      setPassword("");
      await refresh();
      if (!stillFocused() || !scope.current()) return;
      const push = await registerForPush("driver", scope);
      if (!stillFocused() || !scope.current()) return;
      if (push.ok) { pushToken.current = push.token; setPushState(null); }
      else setPushState(push.detail ?? "Push notifications are unavailable on this device");
    } catch (e) {
      if (stillFocused() && scope.current()) setError(e instanceof Error ? e.message : "Sign-in failed");
    } finally {
      if (stillFocused() && scope.current()) setBusy(false);
    }
  }

  async function handleSignOut() {
    const actionVersion = sync.beginAction();
    if (actionVersion === null) return;
    setBusy(true); setError(null);
    try {
      await stopTracking();
      if (!sync.isCurrent(actionVersion)) return;
      // Retire this phone's token whichever launch registered it.
      await unregisterPush(pushToken.current ?? undefined);
      if (!sync.isCurrent(actionVersion)) return;
      await signOut();
      if (!sync.isCurrent(actionVersion)) return;
      setSignedIn(false); setDriver(null); setDispatch(null); setJobs([]); setEarnings(null); setOtp({});
    } catch (e) {
      if (sync.isCurrent(actionVersion)) setError(e instanceof Error ? e.message : "Could not sign out. Please retry.");
    } finally {
      if (sync.isCurrent(actionVersion)) setBusy(false);
      await sync.finishAction(actionVersion);
    }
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
    const actionVersion = sync.beginAction();
    if (actionVersion === null) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (!next) {
        await stopTracking();
        if (!sync.isCurrent(actionVersion)) return;
        await driverApi.setAvailability({ status: "OFFLINE" }, sync.capture().signal);
        return;
      }

      const readiness = await prepareTracking(askBackground);
      if (!sync.isCurrent(actionVersion)) return;
      if (!readiness.ok) {
        setError(readiness.detail);
        return;
      }
      setBackgroundTracking(readiness.background);

      // The server refuses ONLINE without a current fix, so send one with it.
      const coords = await currentPosition();
      if (!sync.isCurrent(actionVersion)) return;
      const result = await driverApi.setAvailability({
        status: "ONLINE",
        currentLat: coords.latitude,
        currentLng: coords.longitude,
        accuracy: Math.max(0, Math.round(coords.accuracy ?? 0)),
      }, sync.capture().signal);
      if (!sync.isCurrent(actionVersion)) return;
      if (result.notice) setNotice(result.notice);
      await startTracking(readiness.background, sync.capture());
      if (!sync.isCurrent(actionVersion)) return;
      if (!readiness.background) {
        setNotice("Background location is off. You can stay online while this app is open, but when the screen is off or you switch apps your location stops updating and jobs may stop reaching you.");
      }
      if (!sync.isCurrent(actionVersion)) return;
    } catch (e) {
      if (sync.isCurrent(actionVersion)) setError(e instanceof Error ? e.message : "Could not change your availability");
    } finally {
      if (sync.isCurrent(actionVersion)) setBusy(false);
      await sync.finishAction(actionVersion);
    }
  }

  // Not now is not for good: this explains and asks again, the same way.
  async function allowBackground() {
    const actionVersion = sync.beginAction();
    if (actionVersion === null) return;
    setBusy(true);
    setError(null);
    try {
      await reconsiderBackground();
      if (!sync.isCurrent(actionVersion)) return;
      const readiness = await prepareTracking(askBackground);
      if (!sync.isCurrent(actionVersion)) return;
      if (!readiness.ok) {
        setError(readiness.detail);
        return;
      }
      setBackgroundTracking(readiness.background);
      if (readiness.background) {
        await startTracking(true, sync.capture());
        if (!sync.isCurrent(actionVersion)) return;
        setNotice(null);
      }
    } catch (e) {
      if (sync.isCurrent(actionVersion)) setError(e instanceof Error ? e.message : "Could not turn on background location");
    } finally {
      if (sync.isCurrent(actionVersion)) setBusy(false);
      await sync.finishAction(actionVersion);
    }
  }

  async function act(job: Job, action: string) {
    const actionVersion = sync.beginAction();
    if (actionVersion === null) return;
    setBusy(true);
    setError(null);
    try {
      const code = otp[job.id]?.trim();
      // Before, not after: the server checks these against a fresh position.
      if (action === "start" || action === "arrive" || action === "complete") await sendFreshFix(sync.capture());
      if (!sync.isCurrent(actionVersion)) return;
      await driverApi.act(job.id, action, code || undefined, sync.capture().signal);
      if (!sync.isCurrent(actionVersion)) return;
      setOtp((o) => ({ ...o, [job.id]: "" }));
    } catch (e) {
      const message = e instanceof Error ? e.message : "That action did not go through";
      if (!sync.isCurrent(actionVersion)) return;
      setError(message);
      if (action === "accept") Alert.alert("Job not assigned", message);
    } finally {
      if (sync.isCurrent(actionVersion)) setBusy(false);
      await sync.finishAction(actionVersion);
    }
  }

  if (signedIn === null) {
    return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  }

  if (!signedIn) {
    return (
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.h1}>Admiral sign in</Text>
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
          editable={!busy}
          accessibilityLabel="Email"
        />
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          placeholderTextColor={colors.muted}
          secureTextEntry
          textContentType="password"
          editable={!busy}
          accessibilityLabel="Password"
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
        <Text style={styles.h1}>Jobs are for Admirals</Text>
        <View style={styles.card}>
          <Text style={styles.sub}>
            The account signed in on this phone is not an Admiral’s, so there are no jobs to show.
            If you drive or deliver for NOWWW, sign out and sign in with your Admiral account.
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
          enabled={!busy}
          onRefresh={() => { if (busy) return; setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }}
        />
      }
    >
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.h1}>Admiral</Text>
          <Text style={styles.sub}>
            {driver?.vehicle || "Vehicle"} · {driver?.status?.toLowerCase() || "…"}
          </Text>
        </View>
        <Pressable accessibilityRole="button" disabled={busy} style={{ minHeight: 44, justifyContent: "center" }} onPress={() => void handleSignOut()}>
          <Text style={styles.link}>Sign out</Text>
        </Pressable>
      </View>

      {/* Only once the profile has loaded: with no answer yet (or no signal)
          an approved Admiral was told they were awaiting approval. */}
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
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      {syncError ? (
        <View style={styles.card} accessibilityRole="alert">
          <Text style={styles.warn}>{syncError}</Text>
          <Pressable style={styles.secondary} onPress={() => void refresh()} disabled={busy} accessibilityRole="button">
            <Text style={styles.secondaryText}>Retry updates</Text>
          </Pressable>
        </View>
      ) : null}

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
              the handover, and only for the Admiral holding the job. */}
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
          {(active.status === "ASSIGNED" || (active.status === "ARRIVED" && active.type !== "RIDE" && !active.otpVerified)) && (
            <TextInput
              style={styles.input}
              value={otp[active.id] ?? ""}
              editable={!busy}
              accessibilityLabel={active.status === "ASSIGNED" ? "Pickup code" : "Delivery code"}
              onChangeText={(v) => setOtp((o) => ({ ...o, [active.id]: v.replace(/\D/g, "").slice(0, 6) }))}
              placeholder={active.status === "ASSIGNED" ? "Pickup code" : "Delivery code"}
              placeholderTextColor={colors.muted}
              keyboardType="number-pad"
              maxLength={6}
            />
          )}
          <View style={styles.actions}>
            {active.status === "ASSIGNED" && (
              <>
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || (otp[active.id] ?? "").length !== 6 }} style={styles.primary} onPress={() => void act(active, "start")} disabled={busy || (otp[active.id] ?? "").length !== 6}>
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
              <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || (active.type !== "RIDE" && !active.otpVerified && (otp[active.id] ?? "").length !== 6) }} style={styles.primary} onPress={() => void act(active, "complete")} disabled={busy || (active.type !== "RIDE" && !active.otpVerified && (otp[active.id] ?? "").length !== 6)}>
                <Text style={styles.primaryText}>{active.type === "RIDE" ? "End ride" : "Complete handover"}</Text>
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
      {!feedReason && !stale && jobs.length === 0 ? (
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
                and what this Admiral earns. The customer's name and exact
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
              <Text style={styles.sub}>Offered to another Admiral first. It comes to you if they pass.</Text>
            ) : null}
            <View style={styles.actions}>
              {job.offer ? (
                <Pressable style={styles.secondary} onPress={() => void act(job, "decline")} disabled={busy || lapsed} accessibilityRole="button">
                  <Text style={styles.secondaryText}>Decline</Text>
                </Pressable>
              ) : null}
              <Pressable
                style={[styles.primary, offeredElsewhere || lapsed || busy || !online || !approved || stale ? styles.disabled : null]}
                onPress={() => void act(job, "accept")}
                disabled={busy || offeredElsewhere || lapsed || !online || !approved || stale}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy || offeredElsewhere || lapsed || !online || !approved || stale }}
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
