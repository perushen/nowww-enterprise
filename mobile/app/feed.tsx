import { useState } from "react";
import {
  View,
  Text,
  Pressable,
  FlatList,
  StyleSheet,
  Alert,
} from "react-native";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { createBooking } from "../src/api";

const products = [
  { id: "1", name: "Braai pack for 6", vendor: "FreshMart", price: 489 },
  { id: "2", name: "Weekly veg box", vendor: "Farm Gate", price: 220 },
  { id: "3", name: "Movie night snacks", vendor: "Snack Hub", price: 159 },
  { id: "4", name: "Wine pair", vendor: "Cellar Door", price: 269 },
];

export default function FeedScreen() {
  const [busyId, setBusyId] = useState<string | null>(null);

  async function order(p: (typeof products)[0]) {
    setBusyId(p.id);
    try {
      const { booking } = await createBooking({
        type: "GROCERY",
        total: p.price + 35,
        pickup: { address: p.vendor },
        dropoff: { address: "Home · Umhlanga" },
        aiAgentLog: { product: p, source: "mobile-feed" },
      });
      Alert.alert("Ordered", `Booking ${booking.id.slice(0, 10)}…`, [
        { text: "View orders", onPress: () => router.push("/orders") },
        { text: "OK" },
      ]);
    } catch (e) {
      Alert.alert("Error", e instanceof Error ? e.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={products}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <Text style={styles.sub}>Groceries and meals near you.</Text>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.vendor}>{item.vendor}</Text>
            <View style={styles.row}>
              <Text style={styles.price}>R {item.price.toFixed(2)}</Text>
              <Pressable
                style={styles.btn}
                onPress={() => void order(item)}
                disabled={busyId === item.id}
              >
                <Text style={styles.btnText}>
                  {busyId === item.id ? "…" : "Order"}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  list: { padding: 16, gap: 12 },
  sub: { color: colors.muted, marginBottom: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 10,
  },
  name: { color: colors.text, fontSize: 17, fontWeight: "700" },
  vendor: { color: colors.muted, marginTop: 4 },
  row: {
    marginTop: 14,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  price: { color: colors.primary, fontSize: 18, fontWeight: "800" },
  btn: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  btnText: { color: "#000", fontWeight: "700" },
});
