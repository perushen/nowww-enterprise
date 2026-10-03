import { useCallback, useState } from "react";
import {
  View, Text, Pressable, StyleSheet, ActivityIndicator, ScrollView, Linking, RefreshControl,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, router } from "expo-router";
import { colors, fonts } from "../src/theme";
import { checkout, getBooking, type CheckoutOpened } from "../src/api";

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

type Booking = {
  id: string;
  type?: string;
  status?: string;
  total?: number;
  paymentStatus?: string;
} | null;

export default function CheckoutScreen() {
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const [booking, setBooking] = useState<Booking>(null);
  const [opened, setOpened] = useState<CheckoutOpened | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!bookingId) { setLoading(false); return; }
    setError(null);
    try {
      setBooking((await getBooking(bookingId)) as Booking);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load that order");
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
      const result = await checkout(bookingId);
      setOpened(result);
      if (result.url) {
        const can = await Linking.canOpenURL(result.url);
        if (!can) throw new Error("No browser is available to open the payment page.");
        await Linking.openURL(result.url);
      } else {
        // demo and proposal modes settle server-side and return no page.
        await load();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the payment page");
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

  const paid = booking?.paymentStatus === "PAID";

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={colors.primary} />}
    >
      <View style={styles.card}>
        <Text style={styles.heading}>{paid ? "Paid" : "Pay for your order"}</Text>
        <Text style={styles.muted}>
          {booking?.type ?? "Order"} · {booking?.status ?? "—"}
        </Text>

        {/* The server's total for this booking, displayed and never computed. */}
        {typeof booking?.total === "number" ? (
          <Text style={styles.total}>R {booking.total.toFixed(2)}</Text>
        ) : null}

        {opened?.notice ? <Text style={styles.notice}>{opened.notice}</Text> : null}

        {opened?.testMode ? (
          // Somebody must never believe a test payment was real money.
          <Text style={styles.notice}>
            This is a test payment. No real money moves.
          </Text>
        ) : null}

        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}

        {paid ? (
          <Pressable style={styles.button} onPress={() => router.push("/orders")} accessibilityRole="button">
            <Text style={styles.buttonLabel}>See your orders</Text>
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
                <Text style={styles.buttonLabel}>{opened ? "Open payment again" : "Pay now"}</Text>
              )}
            </Pressable>
            {opened?.url ? (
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
  button: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14,
    alignItems: "center", justifyContent: "center", marginTop: 16, minHeight: 48,
  },
  busy: { opacity: 0.7 },
  buttonLabel: { color: colors.onPrimary, fontSize: 16, fontFamily: fonts.bold },
  note: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 12, fontFamily: fonts.regular },
});
