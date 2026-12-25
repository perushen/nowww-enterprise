import {usePrivateOrderAccount} from "../src/use-private-order-account";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator, ScrollView, RefreshControl,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, router } from "expo-router";
import { colors, fonts } from "../src/theme";
import { ApiError } from "../src/request";
import {
  cancelBooking, confirmCollected, getBooking, renewCode, type CustomerBooking,
} from "../src/api";
import { chatApi } from "../src/chat-api";
import { customerOrderLine, canConfirmCollection, canReviewCustomerPayment,paymentReviewHeld,paymentReviewClear,isTestPaymentStatus } from "../src/customer-order-status";

/**
 * One order, as its customer follows it: the app's version of the website's
 * /track/[id] page, with the same rules.
 *
 * Every button here is one the server will accept at this moment, so nobody
 * is offered something that can only be refused:
 *   - cancel only while PENDING or ASSIGNED, which is what the cancel route
 *     accepts ("Contact support" otherwise);
 *   - the handover code only once the order is paid, because a code completes
 *     a handover and an unpaid order must not be handed over, and never on a
 *     collection, where there is no General to show it to;
 *   - "I have collected my order" only on a collection that the store has
 *     marked ready;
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
  { key: "ASSIGNED", label: "Admiral assigned" },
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
  const account=usePrivateOrderAccount();
  if (!account) return <View style={{flex:1,justifyContent:"center",alignItems:"center"}}><ActivityIndicator color={colors.primary}/></View>;
  return <AccountTrackScreen subject={account.id} key={account.generation}/>;
}
function AccountTrackScreen({subject}:{subject:string|null}) {
  const params = useLocalSearchParams<{ id?: string }>();
  const [lookup, setLookup] = useState("");
  const [lookedUp, setLookedUp] = useState<string | null>(null);
  // An id from a notification or the orders list wins over a typed one.
  const id = params.id ?? lookedUp;
  const [loadedBooking, setBooking] = useState<CustomerBooking | null>(null);
  // Only the order asked for: when a new id arrives, the last one's details
  // are not shown under it while the new one loads.
  const booking = loadedBooking && loadedBooking.id === id ? loadedBooking : null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The server answered 401: the only error that signing in can fix. */
  const [needsSignIn, setNeedsSignIn] = useState(false);
  /** Polls failing to reach the server at all: what is on screen is kept and marked stale. */
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState<"cancel" | "collect" | "code" | "chat" | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const ended = booking ? isTestPaymentStatus(booking.paymentStatus)||["COMPLETED", "CANCELLED"].includes(booking.status) : false;
  const endedRef = useRef(false);
  const held=paymentReviewHeld(booking);
  useEffect(() => { endedRef.current = ended&&!held; }, [ended,held]);

  const readRevision=useRef(0);
  const privateAction=useRef(false);
  const routeId=useRef(id);
  useLayoutEffect(()=>{routeId.current=id;readRevision.current++;},[id]);
  const load = useCallback(async (bookingId: string) => {
    if(privateAction.current)return;
    const revision=++readRevision.current;
    try {
      const next = await getBooking(bookingId,subject);
      if(revision!==readRevision.current||routeId.current!==bookingId)return;
      setBooking(next);
      setError(null);
      setNeedsSignIn(false);
      setOffline(false);
    } catch (e) {
      if(revision!==readRevision.current||routeId.current!==bookingId)return;
      if (e instanceof ApiError && e.status === 0) {
        // No answer at all. This screen is open at the door, with the code on
        // it, which is exactly where signal drops: keep what is known.
        setOffline(true);
        return;
      }
      setBooking(null);
      setNeedsSignIn(e instanceof ApiError && e.status === 401);
      setError(e instanceof ApiError && e.status === 401
        ? "Sign in with the account that placed this order to follow it."
        : messageOf(e, "This order is unavailable."));
    }
  }, [subject]);

  // Asked every few seconds while this screen is in front and the order is
  // still moving; a finished order has nothing left to change.
  useFocusEffect(useCallback(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    void load(id).finally(() => { if (active) setLoading(false); });
    const timer = setInterval(() => {
      if (!endedRef.current) void load(id);
    }, POLL_MS);
    return () => { active = false;readRevision.current++;clearInterval(timer); };
  }, [id, load]));

  async function cancel() {
    if (!booking || offline || !paymentReviewClear(booking) || privateAction.current) return;
    privateAction.current=true;readRevision.current++;const bookingId=booking.id;
    setBooking(b=>b?.id===bookingId?{...b,otpCode:null,pickupCode:null}:b);
    setBusy("cancel");
    setActionError(null);
    setNotice(null);
    try {
      const result = await cancelBooking(booking.id,subject);
      // Merged, not replaced: the cancel answer is the bare order, without the
      // General's details or the fields the detail route works out.
      setBooking((b) => (b && result.booking?.id === b.id && result.booking.status === "CANCELLED" ? { ...b, ...result.booking } : b));
      if (routeId.current===bookingId && result.message) setNotice(result.message);
      setConfirmingCancel(false);
    } catch (e) {
      setActionError(messageOf(e, "We could not cancel that. Refresh and check its current status."));
    } finally {
      privateAction.current=false;setBusy(null);
      if(routeId.current===bookingId)void load(bookingId);
    }
  }

  const collectingRef = useRef(false);
  async function collected() {
    if (!booking || offline || !paymentReviewClear(booking) || busy !== null || privateAction.current || collectingRef.current || !canConfirmCollection(booking)) return;
    collectingRef.current = true;
    setBusy("collect");
    setActionError(null);
    setBooking(b=>b?.id===booking.id?{...b,canConfirmCollection:false}:b);
    try {
      await confirmCollected(booking.id,subject);
      await load(booking.id);
    } catch (e) {
      setActionError(messageOf(e, "Could not confirm collection"));
      await load(booking.id);
    } finally {
      collectingRef.current = false;
      setBusy(null);
    }
  }

  async function newCode() {
    if (!booking || offline || !paymentReviewClear(booking) || privateAction.current || booking.fulfillment==="collection") return;
    privateAction.current=true;readRevision.current++;const bookingId=booking.id;
    setBooking(b=>b?.id===bookingId?{...b,otpCode:null}:b);
    setBusy("code");
    setActionError(null);
    try {
      const result = await renewCode(booking.id, "delivery",undefined,{subject});
      if (result.otpCode) setBooking((b) => (b?.id===bookingId ? { ...b, otpCode: result.otpCode, otpVerified: false } : b));
    } catch (e) {
      setActionError(messageOf(e, "Could not renew the code"));
    } finally {
      privateAction.current=false;setBusy(null);
      if(routeId.current===bookingId)void load(bookingId);
    }
  }

  /** Conversations stay on NOWWW, where support and the audit trail can see them. */
  async function message(kind: "CUSTOMER_DRIVER" | "CUSTOMER_MERCHANT") {
    if (!booking) return;
    setBusy("chat");
    setActionError(null);
    try {
      const { conversation } = await chatApi.open(booking.id, kind);
      router.push({ pathname: "/chat", params: { id: conversation.id } });
    } catch (e) {
      setActionError(messageOf(e, "Could not open the conversation"));
    } finally {
      setBusy(null);
    }
  }

  const isCollection = booking?.fulfillment === "collection";
  const steps = isCollection ? COLLECTION_STEPS : DELIVERY_STEPS;
  const stepIndex = booking ? Math.max(0, steps.findIndex((s) => s.key === (isCollection && booking.status === "ARRIVED" && (offline || !canConfirmCollection(booking)) ? "PENDING" : booking.status))) : 0;
  const canPay = booking && !ended && !offline && canReviewCustomerPayment(booking);
  // Once the store has started on it, or a General has taken it, cancelling
  // goes through support (the server refuses it here): no button that can
  // only fail.
  const storeStarted = Boolean(booking?.vendorId) &&
    (booking?.merchantStatus === "PREPARING" || booking?.merchantStatus === "READY" || booking?.status === "ASSIGNED");
  const canCancel = booking && paymentReviewClear(booking) && ["PENDING", "ASSIGNED"].includes(booking.status) && !storeStarted;
  const showCode = !held&&Boolean(booking?.otpCode) && booking?.paymentStatus === "PAID" && !isCollection && !booking?.otpVerified && !ended;
  const readyToCollect = !offline && canConfirmCollection(booking);
  const paidThenCancelled = !held&&booking?.status === "CANCELLED" && (booking.paymentStatus === "PAID" || booking.paymentStatus === "REFUNDED");

  if(booking&&isTestPaymentStatus(booking.paymentStatus))return <ScrollView style={styles.root} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={false} onRefresh={()=>{if(id)void load(id);}} tintColor={colors.primary}/>}>
    <View style={styles.card}>
      <Text style={styles.eyebrow}>TEST RECEIPT</Text>
      <Text style={styles.headline} accessibilityLiveRegion="polite">{paymentReviewHeld(booking)?"Payment under review":booking.paymentStatus==="TEST_REFUNDED"?"Test refund recorded":"Test payment confirmed"}</Text>
      <Text style={styles.sub}>{paymentReviewHeld(booking)?customerOrderLine(booking):booking.paymentStatus==="TEST_REFUNDED"?"No real money was received or returned.":"No real money was charged. No order will be prepared or dispatched."}</Text>
      <Text style={styles.meta}>Ref {booking.id}</Text>
      <Pressable style={styles.btn} onPress={()=>router.push("/orders")} accessibilityRole="button"><Text style={styles.btnText}>View orders</Text></Pressable>
    </View>
  </ScrollView>;
  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={false} onRefresh={() => { if (id) void load(id); }} tintColor={colors.primary} />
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
            <Text style={styles.headline} accessibilityLiveRegion="polite">{customerOrderLine({...booking,canConfirmCollection:readyToCollect})}</Text>
            {booking.vendor?.businessName ? <Text style={styles.sub}>{booking.vendor.businessName}</Text> : null}
            {/* A General following a job gets the booking without its total, and this read "R NaN". */}
            {Number.isFinite(booking.total) ? <Text style={styles.total}>R {booking.total.toFixed(2)}</Text> : null}
            <Text style={styles.meta}>Ref {booking.id.slice(0, 10)} · {new Date(booking.createdAt).toLocaleString("en-ZA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</Text>
          </View>

          {/* The server decides this, from the window its own follow-up uses. */}
          {booking.merchantOverdue && !ended ? (
            <View style={[styles.card, styles.warnCard]}>
              <Text style={styles.body}>
                The store is taking longer than usual. We’ve asked them and are following up. You can cancel for a refund while it hasn’t started.
              </Text>
            </View>
          ) : null}

          {notice ? <Text style={styles.body} accessibilityRole="alert">{notice}</Text> : null}

          {showCode ? (
            <View style={[styles.card, styles.codeCard]}>
              <Text style={styles.eyebrow}>Handover code</Text>
              <Text style={styles.sub}>Show this code to your Admiral when they arrive. Never share it in chat.</Text>
              <Text style={styles.code} selectable accessibilityLabel={`Handover code ${booking.otpCode?.split("").join(" ")}`}>
                {booking.otpCode}
              </Text>
              <Pressable style={styles.secondary} onPress={() => void newCode()} disabled={busy !== null} accessibilityRole="button">
                <Text style={styles.secondaryText}>{busy === "code" ? "Renewing…" : "New code"}</Text>
              </Pressable>
            </View>
          ) : null}

          {/* While the store's part is the whole story: paid, nobody on the road yet. */}
          {!held&&booking.vendorId && booking.status === "PENDING" && booking.paymentStatus === "PAID" ? (
            <View style={styles.card}>
              <Text style={styles.eyebrow}>The store</Text>
              <Text style={styles.body}>
                {booking.merchantStatus === "PREPARING"
                  ? "Preparing your order"
                  : booking.merchantStatus === "READY"
                    ? isCollection ? "Awaiting confirmation of collection readiness" : "Ready for the Admiral to collect"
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
                      {booking.paymentStatus === "REFUNDED" ? "Refund sent to your bank" : "We're arranging your refund"}
                    </Text>
                    <Text style={styles.sub}>
                      Your bank decides when it shows on your statement; this can take several business days.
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
              <Text style={styles.sub}>You collect this order from the store. No Admiral is involved.</Text>
            ) : booking.driver ? (
              <Text style={styles.body}>
                {booking.driver.user?.name ?? "Your Admiral"}
                {booking.driver.vehicle ? ` · ${booking.driver.vehicle}` : ""}
              </Text>
            ) : (
              <Text style={styles.sub}>No Admiral has been assigned yet.</Text>
            )}
            {!ended && (booking.driver || booking.vendorId) ? (
              <View style={styles.row}>
                {booking.driver && !isCollection ? (
                  <Pressable style={styles.secondary} onPress={() => void message("CUSTOMER_DRIVER")} disabled={busy !== null} accessibilityRole="button">
                    <Text style={styles.secondaryText}>Message Admiral</Text>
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
            <>
              <Pressable style={styles.btn} onPress={() => void collected()} disabled={busy !== null} accessibilityRole="button">
                {busy === "collect" ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.btnText}>I have collected my order</Text>}
              </Pressable>
              <Text style={styles.sub}>Tap this once the store has handed it to you.</Text>
            </>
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
                  Cancel this order?{booking.paymentStatus === "PAID" ? " A refund to your card is requested straight away." : ""}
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
