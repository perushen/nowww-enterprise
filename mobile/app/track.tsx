import { useCallback, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from "react-native";
import { useFocusEffect, router } from "expo-router";
import { colors, fonts } from "../src/theme";
import { getBooking } from "../src/api";

export default function TrackScreen() {
  const [id, setId] = useState("");
  const [loading, setLoading] = useState(false);
  const [booking, setBooking] = useState<{
    id: string;
    type: string;
    status: string;
    paymentStatus?: string;
    total: number;
    pickup?: { address?: string };
    dropoff?: { address?: string };
  } | null>(null);

  /**
   * Stable across renders, so the focus effect can depend on it honestly
   * rather than being told to ignore a dependency. A plain function here is
   * redefined every render, which makes the dependency array either a lie or
   * a loop.
   */
  const load = useCallback(async (bookingId: string) => {
    if (!bookingId.trim()) return;
    setLoading(true);
    try {
      /**
       * Through the authenticated client. This used to call fetch directly,
       * so it asked the server as a stranger -- and the server scopes a
       * booking to its owner, which is the whole reason tracking somebody
       * else's order is not possible.
       */
      setBooking((await getBooking(bookingId.trim())) as typeof booking);
    } catch (e) {
      Alert.alert("Error", e instanceof Error ? e.message : "Failed");
      setBooking(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      // Re-read on focus when there is something to re-read.
      if (booking?.id) void load(booking.id);
    }, [booking, load]),
  );

  function pay() {
    if (!booking) return;
    /**
     * The payment screen, rather than a second implementation here.
     *
     * What was here called /api/checkout without a token -- so it asked the
     * server as a stranger about somebody's order -- then announced "Stripe"
     * on a deployment that uses Paystack, and told the customer to open a
     * checkout URL it never gave them. Three ways to fail, in a function whose
     * job the checkout screen already does properly.
     */
    router.push({ pathname: "/checkout", params: { bookingId: booking.id } });
  }

  return (
    <View style={styles.root}>
      <Text style={styles.sub}>Look up a booking by ID and pay or track.</Text>
      <TextInput
        style={styles.input}
        value={id}
        onChangeText={setId}
        placeholder="Booking id"
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
      />
      <Pressable
        style={styles.btn}
        onPress={() => void load(id)}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <Text style={styles.btnText}>Load booking</Text>
        )}
      </Pressable>

      {booking && (
        <View style={styles.card}>
          <Text style={styles.type}>{booking.type}</Text>
          <Text style={styles.meta}>
            {booking.status} · {booking.paymentStatus ?? "UNPAID"}
          </Text>
          <Text style={styles.route}>
            {booking.pickup?.address ?? "—"} → {booking.dropoff?.address ?? "—"}
          </Text>
          <Text style={styles.total}>R {Number(booking.total).toFixed(2)}</Text>
          {(!booking.paymentStatus ||
            booking.paymentStatus === "UNPAID" ||
            booking.paymentStatus === "FAILED") && (
            <Pressable style={styles.pay} onPress={() => void pay()}>
              <Text style={styles.btnText}>Pay now</Text>
            </Pressable>
          )}
          <Pressable
            style={styles.link}
            onPress={() => router.push("/orders")}
          >
            <Text style={styles.linkText}>All orders</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, padding: 16 },
  sub: { color: colors.muted, marginBottom: 14, fontFamily: fonts.regular },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    color: colors.text,
    paddingHorizontal: 14,
    height: 48,
    marginBottom: 12,
    fontFamily: fonts.regular,
  },
  btn: {
    backgroundColor: colors.primary,
    borderRadius: 14,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: { color: colors.onPrimary, fontFamily: fonts.extrabold },
  card: {
    marginTop: 20,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  type: { color: colors.text, fontSize: 18, fontFamily: fonts.bold },
  meta: { color: colors.primary, marginTop: 6, fontSize: 12, fontFamily: fonts.semibold },
  route: { color: colors.muted, marginTop: 10, fontFamily: fonts.regular },
  total: { color: colors.primary, fontSize: 22, marginTop: 12, fontFamily: fonts.extrabold },
  pay: {
    marginTop: 16,
    backgroundColor: colors.primary,
    borderRadius: 12,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  link: { marginTop: 12, alignItems: "center" },
  linkText: { color: colors.muted, fontFamily: fonts.regular },
});
