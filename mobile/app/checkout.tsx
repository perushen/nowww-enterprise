import {usePrivateOrderAccount} from "../src/use-private-order-account";
import { useCallback, useRef, useState } from "react";
import {
  View, Text, Pressable, StyleSheet, ActivityIndicator, ScrollView, Linking, RefreshControl,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, router } from "expo-router";
import { colors, fonts } from "../src/theme";
import { ApiError } from "../src/request";
import { checkout, getBooking, verifyPayment, type CheckoutOpened, type CustomerBooking } from "../src/api";
import { customerOrderLine,canReviewCustomerPayment,paymentReviewHeld,paymentReviewClear,isTestPaymentStatus } from "../src/customer-order-status";
import { nativeHostedCheckoutUrl } from "../../lib/checkout-url";
import { reviewedCheckoutAmount } from "../../lib/checkout-receipt";

/**
 * Paying for an order.
 *
 * The reviewed payable amount is only a comparison guard, never a price override.
 * It displays the server’s total and credit exactly. The server prices
 * the booking it already holds, so nothing typed or stored in this app can
 * change what is charged -- which is the same rule the ride quote follows, for
 * the same reason.
 *
 * Idempotent server review is repeated immediately before opening a verified link.
 * The provider's page opens in the system browser rather than a web view. A
 * card form inside an app's own web view is exactly what a phishing screen
 * looks like, and people are right to distrust it; the browser shows a real
 * address bar and a real padlock. The cost is that returning is manual, so
 * this screen re-reads the order every time it comes back into focus and
 * believes the server rather than assuming the trip out went well.
 */

/** What a refused or failed request said, in the server's own words. */
function messageOf(e: unknown, fallback: string) {
  return e instanceof Error && e.message ? e.message : fallback;
}

export default function CheckoutScreen() {
  const {bookingId}=useLocalSearchParams<{bookingId?:string}>();
  const account=usePrivateOrderAccount();
  if (!account) return <View style={{flex:1,justifyContent:"center",alignItems:"center"}}><ActivityIndicator color={colors.primary}/></View>;
  return <AccountCheckoutScreen subject={account.id} key={account.generation+":"+String(bookingId??"")}/>;
}
function AccountCheckoutScreen({subject}:{subject:string|null}) {
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const [booking, setBooking] = useState<CustomerBooking | null>(null);
  const [opened, setOpened] = useState<CheckoutOpened | null>(null);
  /** The provider's answer about the attempt opened from this screen. */
  const [attempt, setAttempt] = useState<"pending" | "failed" | "unverified" | "cancelled" | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** The server answered 401: the only failure that signing in can fix. */
  const [needsSignIn, setNeedsSignIn] = useState(false);
  // Read inside the focus effect without making it re-run on every change.
  const openedRef = useRef<CheckoutOpened | null>(null);
  const busyRef=useRef(false);
  const revision=useRef(0);
  const focused=useRef(false);
  const [readyToOpen,setReadyToOpen]=useState(false);

  const load = useCallback(async () => {
    if (!bookingId) { setLoading(false); return; }
    const read=++revision.current;
    setReadyToOpen(false);setLoading(true);
    const current=()=>focused.current&&revision.current===read;
    setError(null);
    try {
      // Back from the provider's page: ask the provider, through NOWWW, before
      // reading the order. A declined card otherwise reads as "pending" until
      // a webhook arrives, and the customer is left with nothing to do.
      let next=await getBooking(bookingId,subject);
      if(!current())return;
      const tried = paymentReviewClear(next)?openedRef.current:null;
      let verdict:Awaited<ReturnType<typeof verifyPayment>>|"unverified"|null=null;
      if (tried) {
        try {
          verdict = await verifyPayment(tried,subject);
        } catch {
          verdict="unverified";
        }
      }
      if(tried)next=await getBooking(bookingId,subject);
      if(current()){setBooking(next);if(!paymentReviewClear(next)){openedRef.current=null;setOpened(null);setReadyToOpen(false);}setNeedsSignIn(false);setAttempt(verdict==="paid"? ((["PAID","REFUNDED"].includes(next.paymentStatus||"")||isTestPaymentStatus(next.paymentStatus))?null:"unverified"):verdict);}
    } catch (e) {
      if(!current())return;
      setBooking(null);
      setNeedsSignIn(e instanceof ApiError && e.status === 401);
      setError(messageOf(e, "Could not load that order"));
    } finally {
      if(current())setLoading(false);
    }
  }, [bookingId,subject]);

  // Re-read on every focus. Coming back from the browser is the main way this
  // screen learns anything, and the server is the only thing that knows.
  useFocusEffect(useCallback(() => {focused.current=true;void load();return()=>{focused.current=false;revision.current++;};}, [load]));

  async function pay() {
    const cents=reviewedCheckoutAmount(booking);
    if (!bookingId || !booking || !canReviewCustomerPayment(booking) || cents===null || loading || busyRef.current || !focused.current || attempt==="unverified" || attempt==="cancelled" ||
        ["CANCELLED","COMPLETED"].includes(booking.status)||["PAID","REFUNDED"].includes(booking.paymentStatus||"")) return;
    busyRef.current=true;const action=++revision.current;setBusy(true);setError(null);
    try {
      const currentOrder=await getBooking(bookingId,subject);
      if(!focused.current||revision.current!==action)return;
      setBooking(currentOrder);
      if(!canReviewCustomerPayment(currentOrder)||reviewedCheckoutAmount(currentOrder)!==cents){openedRef.current=null;setOpened(null);setReadyToOpen(false);setError(paymentReviewHeld(currentOrder)?customerOrderLine(currentOrder):"Payment eligibility or amount changed. Refresh before paying.");return;}
      if(readyToOpen&&openedRef.current&&openedRef.current.amountCents===cents){
        // A deliberate second tap opens only the currently displayed, verified
        // provider attempt, including its test/live flag. Never open stale links.
        const prior=openedRef.current;
        const fresh=await checkout(bookingId,subject,cents);
        if(!focused.current||revision.current!==action)return;
        // A provider may expire an attempt while the review is on screen.
        // A different session, URL or test/live mode requires another review.
        const same=prior.provider===fresh.provider&&prior.reference===fresh.reference&&prior.sessionId===fresh.sessionId
          &&prior.testMode===fresh.testMode&&prior.url===fresh.url&&prior.ownerId===fresh.ownerId;
        const url=nativeHostedCheckoutUrl(fresh);
        setOpened(fresh);openedRef.current=fresh;
        if(same&&url){setReadyToOpen(false);await Linking.openURL(url);}
        else setReadyToOpen(true);
      } else {
        const result=await checkout(bookingId,subject,cents);
        if(!focused.current||revision.current!==action)return;
        nativeHostedCheckoutUrl(result);
        setOpened(result);openedRef.current=result;setAttempt(null);setReadyToOpen(true);
      }
    } catch(e) {
      if(focused.current&&revision.current===action){setReadyToOpen(false);setError(messageOf(e,"Could not open the payment page"));setAttempt("unverified");}
    } finally {
      busyRef.current=false;setBusy(false);
    }
  }

  if (!bookingId) {
    return (
      <View style={[styles.root, styles.centre]}>
        <Text style={styles.muted}>No order was given to pay for.</Text>
      </View>
    );
  }

  if (loading) {
    return (
      <View style={[styles.root, styles.centre]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!booking) {
    // Most often not signed in: an order is only shown to the account that placed it.
    return (
      <View style={styles.root}>
        <View style={[styles.card, styles.content]}>
          <Text style={styles.heading}>Pay for your order</Text>
          <Text style={styles.error} accessibilityRole="alert">{error ?? "That order could not be found."}</Text>
          {/* Sign in only when that is the problem: under "Booking not found"
              it sent somebody already signed in nowhere useful. */}
          {needsSignIn ? (
            <Pressable style={styles.button} onPress={() => router.push("/account")} accessibilityRole="button">
              <Text style={styles.buttonLabel}>Sign in</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.button} onPress={() => router.push("/orders")} accessibilityRole="button">
              <Text style={styles.buttonLabel}>Your orders</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  const due=reviewedCheckoutAmount(booking);
  const held=paymentReviewHeld(booking);
  const clear=paymentReviewClear(booking);
  const paid = clear&&booking.paymentStatus === "PAID";
  const sandbox=isTestPaymentStatus(booking.paymentStatus);
  const closed = sandbox||["CANCELLED", "COMPLETED"].includes(booking.status) || booking.paymentStatus === "REFUNDED" || attempt==="cancelled";
  const failed = attempt === "failed" || booking.paymentStatus === "FAILED";
  // A started attempt the provider has not settled. Paying again reopens it.
  const started = !failed && (attempt === "pending" || booking.paymentStatus === "PENDING");

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={colors.primary} />}
    >
      <View style={styles.card}>
        <Text style={styles.heading}>
          {held?"Payment under review":sandbox?(booking.paymentStatus==="TEST_REFUNDED"?"Test refund recorded":"Test payment confirmed"):!clear?"Payment status unavailable":closed ? "This order is closed" : paid ? "Paid" : failed ? "Payment did not go through" : "Pay for your order"}
        </Text>
        <Text style={styles.muted}>{customerOrderLine(booking)}</Text>

        {held||sandbox?null:due!==null ? <Text style={styles.total}>R {(due/100).toFixed(2)}</Text> : <Text style={styles.warn}>Exact payable amount is unverified. Refresh your order.</Text>}
        {!held&&!sandbox&&due!==null&&(booking.creditAppliedCents??0)>0 ? <Text style={styles.muted}>Order R {(booking.totalCents!/100).toFixed(2)} · credit R {(booking.creditAppliedCents!/100).toFixed(2)}</Text>:null}

        {opened?.notice ? <Text style={styles.notice}>{opened.notice}</Text> : null}

        {opened?.testMode ? (
          // Somebody must never believe a test payment was real money.
          <Text style={styles.notice}>
            This is a test payment. No real money moves.
          </Text>
        ) : null}

        {clear&&!paid && !closed && failed ? (
          <Text style={styles.warn} accessibilityRole="alert">
            The payment service told us this payment was not completed. Your order is still open, and you can try paying again.
          </Text>
        ) : null}
        {clear&&!paid && !closed && started ? (
          <Text style={styles.notice}>
            A payment was started for this order but is not confirmed. Check its status before trying again.
          </Text>
        ) : null}

        {!held&&attempt==="unverified"&&!closed&&!paid?<Text style={styles.warn}>Payment status is unverified. Refresh before attempting another payment.</Text>:null}
        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}

        {held||paid || closed ? (
          <Pressable
            style={styles.button}
            onPress={() => router.push({ pathname: "/track", params: { id: booking.id } })}
            accessibilityRole="button"
          >
            <Text style={styles.buttonLabel}>See your order</Text>
          </Pressable>
        ) : !clear||attempt==="unverified"||due===null ? (
          <Pressable style={styles.button} onPress={()=>{setReadyToOpen(false);void load();}} accessibilityRole="button">
            <Text style={styles.buttonLabel}>Refresh order and payment status</Text>
          </Pressable>
        ) : (
          <>
            <Pressable
              style={[styles.button, busy && styles.busy]}
              onPress={() => void pay()}
              disabled={busy}
              accessibilityRole="button"
            >
              {busy ? <ActivityIndicator color={colors.onPrimary} /> : (
                <Text style={styles.buttonLabel}>
                  {readyToOpen ? (opened?.testMode ? "Open test payment" : "Open secure payment") : failed ? "Try paying again" : started || opened ? "Continue payment" : "Review payment"}
                </Text>
              )}
            </Pressable>
            {opened?.url ? (
              <Text style={styles.note}>
                Choose from the payment methods offered in your browser. Return here when done;
                we only mark it paid after the provider confirms it.
              </Text>
            ) : null}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centre: { alignItems: "center", justifyContent: "center" },
  content: { padding: 16 },
  card: {
    backgroundColor: colors.surface, borderRadius: 16, padding: 20, gap: 8,
    borderWidth: 1, borderColor: colors.border,
  },
  heading: { color: colors.text, fontSize: 22, fontFamily: fonts.bold },
  muted: { color: colors.muted, fontSize: 14, fontFamily: fonts.regular },
  total: { color: colors.primary, fontSize: 30, marginVertical: 8, fontFamily: fonts.bold },
  notice: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 4, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, marginTop: 8, fontFamily: fonts.regular },
  warn: { color: colors.warning, fontSize: 14, lineHeight: 20, marginTop: 8, fontFamily: fonts.semibold },
  button: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14,
    alignItems: "center", justifyContent: "center", marginTop: 16, minHeight: 48,
  },
  busy: { opacity: 0.7 },
  buttonLabel: { color: colors.onPrimary, fontSize: 16, fontFamily: fonts.bold },
  note: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 12, fontFamily: fonts.regular },
});
