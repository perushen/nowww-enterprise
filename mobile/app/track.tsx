import { useCallback, useEffect, useRef, useState } from "react";
import {
  View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator, ScrollView, RefreshControl,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, router } from "expo-router";
import { colors, fonts } from "../src/theme";
import { ApiError } from "../src/request";
import {
  cancelBooking, getBooking, renewCode, type CustomerBooking,
} from "../src/api";
import { chatApi } from "../src/chat-api";
import { currentSession, supabase } from "../src/session";
import { awaitWithSignal, requestSignal } from "../src/request-signal";
import { customerOrderLine } from "../src/customer-order-status";
import { paymentRefundCopy } from "../../lib/payment-refund-copy";

/**
 * One order, as its customer follows it: the app's version of the website's
 * /track/[id] page, with the same rules.
 *
 * Every button here is one the server will accept at this moment, so nobody
 * is offered something that can only be refused:
 *   - cancel only while PENDING or ASSIGNED, which is what the cancel route
 *     accepts ("Contact support" otherwise);
 *   - the handover code only once the order is paid; the General verifies a
 *     delivery and the store verifies a collection. A customer cannot mark
 *     their own collection complete;
 *   - paying only while the order is open and not yet paid. A PENDING payment
 *     is offered too: a card declined on the provider's page leaves the order
 *     PENDING, and paying again reopens that same attempt and reference.
 *
 * Opened from an order or a notification with its id. The lookup box remains
 * for a reference somebody was given, such as by support.
 */

const POLL_MS = 5_000;

const DELIVERY_STEPS = [
  { key: "PENDING", label: "Request received" },
  { key: "ASSIGNED", label: "General assigned" },
  { key: "IN_PROGRESS", label: "On the way" },
  { key: "ARRIVED", label: "Outside — handover code" },
  { key: "COMPLETED", label: "Completed" },
] as const;

/** A collection never has a General: the store's steps, in the store's words. */
const COLLECTION_STEPS = [
  { key: "PENDING", label: "Order received" },
  { key: "IN_PROGRESS", label: "The store is preparing your order" },
  { key: "ARRIVED", label: "Ready to collect" },
  { key: "COMPLETED", label: "Collected" },
] as const;

function trackingLabel(type: string) {
  return type === "RIDE" ? "Your ride" : type === "DELIVERY" ? "Your delivery" : "Your order";
}

function messageOf(e: unknown, fallback: string) {
  return e instanceof Error && e.message ? e.message : fallback;
}

export default function TrackScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const [lookup, setLookup] = useState("");
  const [lookedUp, setLookedUp] = useState<string | null>(null);
  // An id from a notification or the orders list wins over a typed one.
  const id = params.id ?? lookedUp;
  const [snapshot, setSnapshot] = useState<{ owner: string; booking: CustomerBooking } | null>(null);
  const [actor, setActor] = useState<string | null>(null);
  const [identityReady, setIdentityReady] = useState(false);
  // Only the order asked for: when a new id arrives, the last one's details
  // are not shown under it while the new one loads.
  const booking = identityReady && actor && snapshot?.owner === actor && snapshot.booking.id === id ? snapshot.booking : null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The server answered 401: the only error that signing in can fix. */
  const [needsSignIn, setNeedsSignIn] = useState(false);
  /** Polls failing to reach the server at all: what is on screen is kept and marked stale. */
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState<"cancel" | "code" | "chat" | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const ended = booking ? ["COMPLETED", "CANCELLED"].includes(booking.status) : false;
  const endedRef = useRef(false);
  useEffect(() => { endedRef.current = ended; }, [ended]);

  const focused = useRef(false);
  const identity = useRef<string | null | undefined>(undefined);
  const revision = useRef(0);
  type ScopedWork = { owner: string; bookingId: string; revision: number; controller: AbortController };
  const reading = useRef<ScopedWork | null>(null);
  const acting = useRef<ScopedWork | null>(null);
  const retire = useCallback(() => {
    revision.current++;
    reading.current?.controller.abort(); reading.current = null;
    acting.current?.controller.abort(); acting.current = null;
    setSnapshot(null); setLoading(false); setBusy(null); setError(null);
    setActionError(null); setNotice(null); setOffline(false); setNeedsSignIn(false);
    setConfirmingCancel(false); endedRef.current = false;
  }, []);
  const current = (work: ScopedWork) => focused.current && identity.current === work.owner && revision.current === work.revision && !work.controller.signal.aborted;

  const load = useCallback(async (bookingId: string, owner: string, scope: number) => {
    if (!focused.current || identity.current !== owner || revision.current !== scope || reading.current || acting.current) return;
    const work = { owner, bookingId, revision: scope, controller: new AbortController() };
    reading.current = work; setLoading(true);
    const isCurrent = () => focused.current && identity.current === owner && revision.current === scope && reading.current === work && !work.controller.signal.aborted;
    try {
      const next = await getBooking(bookingId, work.controller.signal);
      if (!isCurrent()) return;
      if (next?.id !== bookingId) throw new Error("The original order status could not be verified.");
      setSnapshot({ owner, booking: next });
      setError(null); setNeedsSignIn(false); setOffline(false);
    } catch (e) {
      if (!isCurrent()) return;
      if (e instanceof ApiError && e.status === 0) {
        // A stale snapshot belongs only to this still-current account/focus.
        setOffline(true); return;
      }
      setSnapshot(null);
      const denied = e instanceof ApiError && (e.status === 401 || e.status === 403);
      setNeedsSignIn(denied); setOffline(false);
      setError(denied ? "Sign in with the account that placed this order to follow it." : messageOf(e, "This order is unavailable."));
    } finally {
      if (isCurrent()) { reading.current = null; setLoading(false); }
    }
  }, []);

  const acceptIdentity = useCallback((owner: string | null, force = false) => {
    // Access-token refresh for the same principal must not restart a mutation.
    if (!force && identity.current === owner) return;
    const changed = identity.current !== undefined && identity.current !== owner;
    identity.current = owner; retire(); setActor(owner);
    if (changed) { setLookup(""); setLookedUp(null); }
    setIdentityReady(focused.current);
    if (!focused.current) return;
    if (!owner) { setNeedsSignIn(true); setError("Sign in with the account that placed this order to follow it."); return; }
    if (id) void load(id, owner, revision.current);
  }, [id, load, retire]);

  // Observe identity changes while hidden too, so returning cannot flash the
  // previous account's pickup, handover code, conversation or payment controls.
  useEffect(() => {
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => acceptIdentity(session?.user.id ?? null));
    return () => subscription?.data.subscription.unsubscribe();
  }, [acceptIdentity]);

  useFocusEffect(useCallback(() => {
    focused.current = true; retire(); setIdentityReady(false);
    let active = true;
    const before = revision.current;
    const initialization = requestSignal();
    void awaitWithSignal(currentSession(), initialization.signal).then(session => {
      if (active && revision.current === before) acceptIdentity(session?.user.id ?? null, true);
    }).catch(() => {
      if (active && revision.current === before) acceptIdentity(null, true);
    }).finally(() => initialization.dispose());
    const timer = setInterval(() => {
      const owner = identity.current;
      if (owner && id && !endedRef.current) void load(id, owner, revision.current);
    }, POLL_MS);
    return () => {
      active = false; focused.current = false;
      initialization.cancel(); initialization.dispose(); clearInterval(timer);
      retire(); setIdentityReady(false);
    };
  }, [id, acceptIdentity, load, retire]));

  function refresh() {
    const owner = identity.current;
    if (id && owner && identityReady) void load(id, owner, revision.current);
  }
  function begin(kind: NonNullable<typeof busy>) {
    const owner = identity.current;
    if (!booking || !owner || !focused.current || acting.current || booking.id !== id) return null;
    reading.current?.controller.abort(); reading.current = null;
    const work = { owner, bookingId: booking.id, revision: revision.current, controller: new AbortController() };
    acting.current = work; setBusy(kind); setLoading(false); setActionError(null);
    return work;
  }
  function finish(work: ScopedWork) {
    if (acting.current === work && current(work)) { acting.current = null; setBusy(null); }
  }
  function fail(work: ScopedWork, error: unknown, fallback: string) {
    if (!current(work)) return;
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      setSnapshot(null); setNeedsSignIn(true); setNotice(null); setConfirmingCancel(false);
      setError("Sign in with the account that placed this order to follow it.");
    } else setActionError(messageOf(error, fallback));
  }

  async function cancel() {
    const work = begin("cancel"); if (!work) return;
    setNotice(null);
    try {
      const result = await cancelBooking(work.bookingId, work.controller.signal);
      if (!current(work)) return;
      if (result.booking?.id !== work.bookingId || result.booking.status !== "CANCELLED") throw new Error("Cancellation could not be verified. Refresh and check this order's status.");
      setSnapshot(previous => previous?.owner === work.owner && previous.booking.id === work.bookingId
        ? { owner: work.owner, booking: { ...previous.booking, ...result.booking } } : previous);
      if (result.message) setNotice(result.message);
      setConfirmingCancel(false);
    } catch (e) { fail(work, e, "We could not cancel that. Refresh and check its current status."); }
    finally { finish(work); }
  }

  async function newCode() {
    const work = begin("code"); if (!work) return;
    try {
      const result = await renewCode(work.bookingId, "delivery", work.controller.signal);
      if (!current(work)) return;
      if (result.otpCode) setSnapshot(previous => previous?.owner === work.owner && previous.booking.id === work.bookingId
        ? { owner: work.owner, booking: { ...previous.booking, otpCode: result.otpCode, otpVerified: false } } : previous);
    } catch (e) { fail(work, e, "Could not renew the code"); }
    finally { finish(work); }
  }

  async function message(kind: "CUSTOMER_DRIVER" | "CUSTOMER_MERCHANT") {
    const work = begin("chat"); if (!work) return;
    try {
      const { conversation } = await chatApi.open(work.bookingId, kind, work.controller.signal);
      if (!current(work)) return;
      router.push({ pathname: "/chat", params: { id: conversation.id } });
    } catch (e) { fail(work, e, "Could not open the conversation"); }
    finally { finish(work); }
  }

  const isCollection = booking?.fulfillment === "collection";
  const steps = isCollection ? COLLECTION_STEPS : DELIVERY_STEPS;
  const stepIndex = booking ? Math.max(0, steps.findIndex((s) => s.key === booking.status)) : 0;
  const unpaid = !booking?.paymentStatus || booking.paymentStatus === "UNPAID" || booking.paymentStatus === "FAILED";
  const canPay = booking && !ended && booking.paymentStatus !== "REFUNDED" && (unpaid || booking.paymentStatus === "PENDING");
  // Once the store has started on it, or a General has taken it, cancelling
  // goes through support (the server refuses it here): no button that can
  // only fail.
  const storeStarted = Boolean(booking?.vendorId) &&
    (booking?.merchantStatus === "PREPARING" || booking?.merchantStatus === "READY" || booking?.status === "ASSIGNED");
  const canCancel = booking && ["PENDING", "ASSIGNED"].includes(booking.status) && !storeStarted;
  const showCode = Boolean(booking?.otpCode) && booking?.paymentStatus === "PAID" && !booking?.otpVerified && !ended;
  const readyToCollect = isCollection && booking?.status === "ARRIVED" && booking.paymentStatus === "PAID";
  const paidThenCancelled = booking?.status === "CANCELLED" && (booking.paymentStatus === "PAID" || booking.paymentStatus === "REFUNDED");
  const testCrypto = booking?.paymentProvider === "x402";
  const refundCopy = paymentRefundCopy(booking?.paymentProvider, booking?.paymentStatus);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.primary} />
      }
    >
      {!id ? (
        <>
          <Text style={styles.sub}>Follow an order by its reference. Your own orders open from Orders.</Text>
          <TextInput
            style={styles.input}
            value={lookup}
            onChangeText={setLookup}
            placeholder="Order reference"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            accessibilityLabel="Order reference"
          />
          <Pressable
            style={styles.btn}
            onPress={() => { if (lookup.trim()) setLookedUp(lookup.trim()); }}
            accessibilityRole="button"
          >
            <Text style={styles.btnText}>Find order</Text>
          </Pressable>
          <Pressable style={styles.link} onPress={() => router.push("/orders")} accessibilityRole="link">
            <Text style={styles.linkText}>Your orders</Text>
          </Pressable>
        </>
      ) : null}

      {id && loading && !booking ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}

      {offline ? (
        <Text style={styles.error} accessibilityRole="alert">
          {/* Nothing is "last known" when the first look never got an answer. */}
          {booking
            ? "No connection. Showing what we last knew; this updates when you are back online."
            : "No connection. This order will load when you are back online."}
        </Text>
      ) : null}

      {error && !booking ? (
        <View style={styles.card}>
          <Text style={styles.error} accessibilityRole="alert">{error}</Text>
          {/* "Sign in" under "Booking not found" sent somebody already signed
              in to a screen that could do nothing for them. */}
          {needsSignIn ? (
            <Pressable style={styles.link} onPress={() => router.push("/account")} accessibilityRole="link">
              <Text style={styles.linkText}>Sign in</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.link} onPress={() => router.push("/orders")} accessibilityRole="link">
              <Text style={styles.linkText}>Your orders</Text>
            </Pressable>
          )}
        </View>
      ) : null}

      {booking ? (
        <>
          <View style={styles.card}>
            <Text style={styles.eyebrow}>{trackingLabel(booking.type)}</Text>
            <Text style={styles.headline} accessibilityLiveRegion="polite">{customerOrderLine(booking)}</Text>
            {testCrypto ? <Text style={styles.sub}>Test crypto payment — no real money</Text> : null}
            {booking.vendor?.businessName ? <Text style={styles.sub}>{booking.vendor.businessName}</Text> : null}
            {/* A General following a job gets the booking without its total, and this read "R NaN". */}
            {Number.isFinite(booking.total) ? <Text style={styles.total}>R {booking.total.toFixed(2)}</Text> : null}
            <Text style={styles.meta}>Ref {booking.id.slice(0, 10)} · {new Date(booking.createdAt).toLocaleString("en-ZA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</Text>
          </View>

          {/* The server decides this, from the window its own follow-up uses. */}
          {booking.merchantOverdue && !ended ? (
            <View style={[styles.card, styles.warnCard]}>
              <Text style={styles.body}>
                {testCrypto ? "The store is taking longer than usual. We’ve asked them and are following up. You can cancel before preparation starts. Test-token returns require operator review; no return transfer is confirmed." : "The store is taking longer than usual. We’ve asked them and are following up. You can cancel for a refund while it hasn’t started."}
              </Text>
            </View>
          ) : null}

          {notice ? <Text style={styles.body} accessibilityRole="alert">{notice}</Text> : null}

          {showCode ? (
            <View style={[styles.card, styles.codeCard]}>
              <Text style={styles.eyebrow}>Handover code</Text>
              <Text style={styles.sub}>{isCollection ? "Show this code to the store when collecting your order. The store verifies the handover. Never share it in chat." : "Show this code to your General when they arrive. Never share it in chat."}</Text>
              <Text style={styles.code} selectable accessibilityLabel={`Handover code ${booking.otpCode?.split("").join(" ")}`}>
                {booking.otpCode}
              </Text>
              <Pressable style={styles.secondary} onPress={() => void newCode()} disabled={busy !== null} accessibilityRole="button">
                <Text style={styles.secondaryText}>{busy === "code" ? "Renewing…" : "New code"}</Text>
              </Pressable>
            </View>
          ) : null}

          {/* While the store's part is the whole story: paid, nobody on the road yet. */}
          {booking.vendorId && booking.status === "PENDING" && booking.paymentStatus === "PAID" ? (
            <View style={styles.card}>
              <Text style={styles.eyebrow}>The store</Text>
              <Text style={styles.body}>
                {booking.merchantStatus === "PREPARING"
                  ? "Preparing your order"
                  : booking.merchantStatus === "READY"
                    ? isCollection ? "Ready to collect" : "Ready for the General to collect"
                    : "Waiting for the store to accept"}
              </Text>
            </View>
          ) : null}

          <View style={styles.card}>
            {booking.status === "CANCELLED" ? (
              <>
                <Text style={styles.error}>This order was cancelled.</Text>
                {/* Not "requested": a request can fail and wait on an operator, and "arranging" stays true. Sent is not received: only the bank knows when the money appears. */}
                {paidThenCancelled ? (
                  <>
                    <Text style={styles.bodyStrong}>
                      {refundCopy.title}
                    </Text>
                    <Text style={styles.sub}>
                      {refundCopy.body}
                    </Text>
                  </>
                ) : null}
              </>
            ) : (
              steps.map((step, i) => (
                <View key={step.key} style={styles.step}>
                  <Text style={i <= stepIndex ? styles.stepDone : styles.stepTodo}>{i <= stepIndex ? "●" : "○"}</Text>
                  <Text style={i === stepIndex ? styles.stepActive : i < stepIndex ? styles.body : styles.sub}>{step.label}</Text>
                </View>
              ))
            )}
          </View>

          <View style={styles.card}>
            {isCollection ? (
              <>
                <Text style={styles.body}>
                  Collect at {booking.vendor?.businessName ?? booking.pickup?.address ?? "the store"}
                </Text>
                {booking.storeAddress ? <Text style={styles.sub}>{booking.storeAddress}</Text> : null}
              </>
            ) : (
              <>
                <Text style={styles.sub}>From {booking.pickup?.address ?? "—"}</Text>
                <Text style={styles.sub}>To {booking.dropoff?.address ?? "—"}</Text>
              </>
            )}
            {isCollection ? (
              <Text style={styles.sub}>You collect this order from the store. No General is involved.</Text>
            ) : booking.driver ? (
              <Text style={styles.body}>
                {booking.driver.user?.name ?? "Your General"}
                {booking.driver.vehicle ? ` · ${booking.driver.vehicle}` : ""}
              </Text>
            ) : (
              <Text style={styles.sub}>No General has been assigned yet.</Text>
            )}
            {!ended && (booking.driver || booking.vendorId) ? (
              <View style={styles.row}>
                {booking.driver && !isCollection ? (
                  <Pressable style={styles.secondary} onPress={() => void message("CUSTOMER_DRIVER")} disabled={busy !== null} accessibilityRole="button">
                    <Text style={styles.secondaryText}>Message General</Text>
                  </Pressable>
                ) : null}
                {booking.vendorId ? (
                  <Pressable style={styles.secondary} onPress={() => void message("CUSTOMER_MERCHANT")} disabled={busy !== null} accessibilityRole="button">
                    <Text style={styles.secondaryText}>Message store</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>

          {readyToCollect ? (
            <View style={styles.card}>
              <Text style={styles.body}>Your order is ready to collect. Show your handover code to the store; the store must verify it before this order completes.</Text>
            </View>
          ) : null}

          {canPay ? (
            <Pressable
              style={styles.btn}
              onPress={() => router.push({ pathname: "/checkout", params: { bookingId: booking.id } })}
              accessibilityRole="button"
            >
              <Text style={styles.btnText}>
                {booking.paymentStatus === "FAILED" ? "Try paying again" : booking.paymentStatus === "PENDING" ? "Continue payment" : "Pay now"}
              </Text>
            </Pressable>
          ) : null}

          {actionError ? <Text style={styles.error} accessibilityRole="alert">{actionError}</Text> : null}

          {canCancel ? (
            confirmingCancel ? (
              <View style={styles.card}>
                <Text style={styles.body}>
                  Cancel this order?{booking.paymentStatus === "PAID" ? refundCopy.cancelNotice : ""}
                </Text>
                <View style={styles.row}>
                  <Pressable style={styles.danger} onPress={() => void cancel()} disabled={busy !== null} accessibilityRole="button">
                    {busy === "cancel" ? <ActivityIndicator color={colors.onDanger} /> : <Text style={styles.dangerText}>Yes, cancel</Text>}
                  </Pressable>
                  <Pressable style={styles.secondary} onPress={() => setConfirmingCancel(false)} disabled={busy !== null} accessibilityRole="button">
                    <Text style={styles.secondaryText}>Keep it</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable style={styles.secondaryWide} onPress={() => setConfirmingCancel(true)} accessibilityRole="button">
                <Text style={styles.secondaryText}>Cancel order</Text>
              </Pressable>
            )
          ) : (
            <Pressable style={styles.link} onPress={() => router.push("/support")} accessibilityRole="link">
              <Text style={styles.linkText}>Problem with this order? Contact support</Text>
            </Pressable>
          )}

          {booking.status === "COMPLETED" ? (
            <Pressable style={styles.link} onPress={() => router.push("/rewards")} accessibilityRole="link">
              <Text style={styles.linkText}>See your credit</Text>
            </Pressable>
          ) : null}

          <Pressable style={styles.link} onPress={() => router.push("/orders")} accessibilityRole="link">
            <Text style={styles.linkText}>All orders</Text>
          </Pressable>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  spinner: { marginTop: 24 },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  body: { color: colors.text, fontSize: 15, lineHeight: 21, fontFamily: fonts.regular },
  bodyStrong: { color: colors.text, fontSize: 15, marginTop: 8, fontFamily: fonts.semibold },
  input: {
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 12,
    color: colors.text, paddingHorizontal: 14, height: 48, fontFamily: fonts.regular,
  },
  btn: {
    backgroundColor: colors.primary, borderRadius: 14, minHeight: 48,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 16,
  },
  btnText: { color: colors.onPrimary, fontSize: 15, fontFamily: fonts.extrabold },
  card: {
    backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border,
    padding: 16, gap: 6,
  },
  warnCard: { borderColor: colors.warning },
  codeCard: { borderColor: colors.primary },
  eyebrow: { color: colors.primary, fontSize: 11, letterSpacing: 1, textTransform: "uppercase", fontFamily: fonts.bold },
  headline: { color: colors.text, fontSize: 20, lineHeight: 26, fontFamily: fonts.bold },
  total: { color: colors.primary, fontSize: 22, marginTop: 4, fontFamily: fonts.extrabold },
  meta: { color: colors.muted, fontSize: 12, fontFamily: fonts.regular },
  code: { color: colors.text, fontSize: 36, letterSpacing: 8, marginVertical: 6, fontFamily: fonts.bold },
  step: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 28 },
  stepDone: { color: colors.primary, fontSize: 12, fontFamily: fonts.bold },
  stepTodo: { color: colors.borderStrong, fontSize: 12, fontFamily: fonts.regular },
  stepActive: { color: colors.primary, fontSize: 15, fontFamily: fonts.semibold },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 8 },
  secondary: {
    minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong,
    alignItems: "center", justifyContent: "center",
  },
  secondaryWide: {
    minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.borderStrong,
    alignItems: "center", justifyContent: "center",
  },
  secondaryText: { color: colors.text, fontSize: 15, fontFamily: fonts.semibold },
  danger: {
    minHeight: 44, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.danger,
    alignItems: "center", justifyContent: "center",
  },
  dangerText: { color: colors.onDanger, fontSize: 15, fontFamily: fonts.bold },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  link: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  linkText: { color: colors.primary, fontSize: 14, fontFamily: fonts.semibold },
});
