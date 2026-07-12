import { useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from "react-native";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { createBooking } from "../src/api";

export default function RideScreen() {
  const [pickup, setPickup] = useState("Umhlanga Rocks");
  const [dropoff, setDropoff] = useState("King Shaka International Airport");
  const [loading, setLoading] = useState(false);
  const estimate = 89;

  async function book() {
    setLoading(true);
    try {
      const { booking } = await createBooking({
        type: "RIDE",
        total: estimate,
        pickup: { address: pickup, city: "Durban" },
        dropoff: { address: dropoff, city: "Durban" },
        aiAgentLog: { source: "mobile-ride" },
      });
      Alert.alert("Ride booked", `Ref ${booking.id.slice(0, 12)}…`, [
        { text: "Orders", onPress: () => router.push("/orders") },
        { text: "OK" },
      ]);
    } catch (e) {
      Alert.alert("Error", e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.root}>
      <Text style={styles.sub}>Safe rides with smart matching.</Text>
      <Text style={styles.label}>Pickup</Text>
      <TextInput
        style={styles.input}
        value={pickup}
        onChangeText={setPickup}
        placeholderTextColor={colors.muted}
      />
      <Text style={styles.label}>Dropoff</Text>
      <TextInput
        style={styles.input}
        value={dropoff}
        onChangeText={setDropoff}
        placeholderTextColor={colors.muted}
      />
      <View style={styles.fare}>
        <Text style={styles.fareLabel}>Estimated fare</Text>
        <Text style={styles.fareValue}>R {estimate.toFixed(2)}</Text>
      </View>
      <Pressable style={styles.btn} onPress={() => void book()} disabled={loading}>
        {loading ? (
          <ActivityIndicator color="#000" />
        ) : (
          <Text style={styles.btnText}>Confirm ride</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, padding: 16 },
  sub: { color: colors.muted, marginBottom: 20 },
  label: { color: colors.muted, marginBottom: 6, fontSize: 13 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    color: colors.text,
    paddingHorizontal: 14,
    height: 48,
    marginBottom: 14,
  },
  fare: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginVertical: 8,
  },
  fareLabel: { color: colors.muted, fontSize: 13 },
  fareValue: {
    color: colors.primary,
    fontSize: 28,
    fontWeight: "800",
    marginTop: 4,
  },
  btn: {
    backgroundColor: colors.primary,
    borderRadius: 14,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  btnText: { color: "#000", fontWeight: "800", fontSize: 16 },
});
