import { useCallback, useRef, useState } from "react";
import {
  View, Text, Pressable, StyleSheet, ActivityIndicator, ScrollView, Linking, RefreshControl,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, router } from "expo-router";
import { colors, fonts } from "../src/theme";
import { ApiError } from "../src/request";
import { checkout, getBooking, verifyPayment, type CheckoutOpened, type CustomerBooking } from "../src/api";
import { customerOrderLine } from "../src/customer-order-status";
import { paymentUrl } from "../src/payment-url";

/**
 * Paying for an order.
 *
 * WHAT THIS SCREEN DOES NOT DO IS THE POINT. It never sends an amount, never
 * decides one, and never shows a total it worked out itself. The server prices
 * the booking it already holds, so nothing typed or stored in this app can
 * change what is charged -- which is the same rule the ride quote follows, for
 * the same reason.
 *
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
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const [booking, setBooking] = useState<CustomerBooking | null>(null);
  const [opened, setOpened] = useState<CheckoutOpened | null>(null);
  /** The provider's answer about the attempt opened from this screen. */
  const [attempt, setAttempt] = useState<"pending" | "failed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** The server answered 401: the only failure that signing in can fix. */
  const [needsSignIn, setNeedsSignIn] = useState(false);
  // Read inside the focus effect without making it re-run on every change.
  const openedRef = useRef<CheckoutOpened | null>(null);

  const load = useCallback(async () => {
    if (!bookingId) { setLoading(false); return; }
    setError(null);
    try {
      // Back from the provider's page: ask the provider, through NOWWW, before
      // reading the order. A declined card otherwise reads as "pending" until
      // a webhook arrives, and the customer is left with nothing to do.
      const tried = openedRef.current;
      if (tried) {
        const verdict = await verifyPayment(tried).catch(() => null);
        if (verdict) setAttempt(verdict === "paid" ? null : verdict);
      }
      setBooking(await getBooking(bookingId));
      setNeedsSignIn(false);
    } catch (e) {
      setNeedsSignIn(e instanceof ApiError && e.status === 401);
      setError(messageOf(e, "Could not load that order"));
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  // Re-read on every focus. Coming back from the browser is the main way this
  // screen learns anything, and the server is the only thing that knows.
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function pay() {
    if (!bookingId) return;
    setBusy(true);
    setError(null);
    try {
      // The same order reopens the same provider attempt and reference, so a
      // second press after a decline or a dropped page cannot charge twice.
      const result = await checkout(bookingId);
      setOpened(result);
      openedRef.current = result;
      setAttempt(null);
      // The local demo provider settles on the server before it answers, and
      // its link is the website's receipt page, so there is nothing to open.
      if (result.url && result.mode !== "demo") {
        await Linking.openURL(paymentUrl(result.url, result.mode));
      } else {
        await load();
      }
    } catch (e) {
      // A pilot proposal, an unapproved store or a closed order is refused by
      // the server, and its sentence is the one the customer should read.
      setError(messageOf(e, "Could not open the payment page"));
    } finally {
      setBusy(false);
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

  const paid = booking.paymentStatus === "PAID";
  const closed = ["CANCELLED", "COMPLETED"].includes(booking.status) || booking.paymentStatus === "REFUNDED";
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
          {paid ? "Paid" : closed ? "This order is closed" : failed ? "Payment did not go through" : "Pay for your order"}
        </Text>
        <Text style={styles.muted}>{customerOrderLine(booking)}</Text>

        {/* The server's total for this booking, displayed and never computed. */}
        {typeof booking.total === "number" ? (
          <Text style={styles.total}>R {booking.total.toFixed(2)}</Text>
        ) : null}

        {opened?.notice ? <Text style={styles.notice}>{opened.notice}</Text> : null}

        {opened?.testMode ? (
          // Somebody must never believe a test payment was real money.
          <Text style={styles.notice}>
            This is a test payment. No real money moves.
          </Text>
        ) : null}

        {!paid && !closed && failed ? (
          <Text style={styles.warn} accessibilityRole="alert">
            The payment service told us this payment was not completed. Your order is still open, and you can try paying again.
          </Text>
        ) : null}
        {!paid && !closed && started ? (
          <Text style={styles.notice}>
            A payment was started for this order and has not been confirmed yet. If you did not finish it, continue below: it reopens the same payment, so you cannot be charged twice.
          </Text>
        ) : null}

        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}

        {paid || closed ? (
          <Pressable
            style={styles.button}
            onPress={() => router.push({ pathname: "/track", params: { id: booking.id } })}
            accessibilityRole="button"
          >
            <Text style={styles.buttonLabel}>See your order</Text>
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
                  {failed ? "Try paying again" : started || opened ? "Continue payment" : "Pay now"}
                </Text>
              )}
            </Pressable>
            {opened?.url && opened.mode !== "demo" ? (
              <Text style={styles.note}>
                Payment opened in your browser. Come back here when you are done and
                this will check whether it went through — it is not marked paid until
                the provider confirms it.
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
