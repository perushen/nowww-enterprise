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
import { colors } from "../src/theme";
import { API_BASE } from "../src/api";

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

  async function load(bookingId: string) {
    if (!bookingId.trim()) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/bookings/${bookingId.trim()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Not found");
      setBooking(data.booking);
    } catch (e) {
      Alert.alert("Error", e instanceof Error ? e.message : "Failed");
      setBooking(null);
    } finally {
      setLoading(false);
    }
  }

  useFocusEffect(
    useCallback(() => {
      // optional auto-refresh if we have an id
      if (booking?.id) void load(booking.id);
    }, [booking?.id]),
  );

  async function pay() {
    if (!booking) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Checkout failed");
      if (data.mode === "demo") {
        Alert.alert("Paid (demo)", "Booking marked paid");
        void load(booking.id);
      } else if (data.url) {
        Alert.alert("Stripe", "Open checkout URL on device browser", [
          { text: "OK" },
        ]);
      }
    } catch (e) {
      Alert.alert("Error", e instanceof Error ? e.message : "Pay failed");
    } finally {
      setLoading(false);
    }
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
          <ActivityIndicator color="#000" />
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
  sub: { color: colors.muted, marginBottom: 14 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    color: colors.text,
    paddingHorizontal: 14,
    height: 48,
    marginBottom: 12,
  },
  btn: {
    backgroundColor: colors.primary,
    borderRadius: 14,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: { color: "#000", fontWeight: "800" },
  card: {
    marginTop: 20,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  type: { color: colors.text, fontSize: 18, fontWeight: "700" },
  meta: { color: colors.primary, marginTop: 6, fontSize: 12, fontWeight: "600" },
  route: { color: colors.muted, marginTop: 10 },
  total: { color: colors.primary, fontSize: 22, fontWeight: "800", marginTop: 12 },
  pay: {
    marginTop: 16,
    backgroundColor: colors.primary,
    borderRadius: 12,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  link: { marginTop: 12, alignItems: "center" },
  linkText: { color: colors.muted },
});
