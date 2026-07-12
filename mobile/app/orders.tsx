import { useCallback, useState } from "react";
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  RefreshControl,
  Pressable,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { colors } from "../src/theme";
import { listBookings } from "../src/api";

type Booking = Awaited<ReturnType<typeof listBookings>>[number];

export default function OrdersScreen() {
  const [items, setItems] = useState<Booking[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      setItems(await listBookings());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <View style={styles.root}>
      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.error}>{error}</Text>
          <Text style={styles.hint}>
            Start the web API (`npm run dev`) and set EXPO_PUBLIC_API_URL if on a
            physical device.
          </Text>
          <Pressable onPress={() => void load()}>
            <Text style={styles.retry}>Retry</Text>
          </Pressable>
        </View>
      )}
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load()}
            tintColor={colors.primary}
          />
        }
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          !error ? (
            <Text style={styles.empty}>No orders yet. Book a ride or feed item.</Text>
          ) : null
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.type}>{item.type}</Text>
              <Text style={styles.status}>{item.status}</Text>
            </View>
            <Text style={styles.route}>
              {item.pickup?.address ?? "—"} → {item.dropoff?.address ?? "—"}
            </Text>
            <Text style={styles.total}>R {Number(item.total).toFixed(2)}</Text>
            <Text style={styles.meta}>
              {new Date(item.createdAt).toLocaleString()}
            </Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  list: { padding: 16, flexGrow: 1 },
  empty: { color: colors.muted, textAlign: "center", marginTop: 40 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 10,
  },
  row: { flexDirection: "row", justifyContent: "space-between" },
  type: { color: colors.text, fontWeight: "700", fontSize: 16 },
  status: { color: colors.primary, fontSize: 12, fontWeight: "600" },
  route: { color: colors.muted, marginTop: 8, fontSize: 13 },
  total: { color: colors.primary, fontWeight: "800", marginTop: 10, fontSize: 18 },
  meta: { color: colors.muted, fontSize: 11, marginTop: 4 },
  errorBox: {
    margin: 16,
    padding: 14,
    borderRadius: 12,
    backgroundColor: "rgba(248,113,113,0.1)",
    borderWidth: 1,
    borderColor: "rgba(248,113,113,0.3)",
  },
  error: { color: colors.danger, fontWeight: "600" },
  hint: { color: colors.muted, fontSize: 12, marginTop: 6 },
  retry: { color: colors.primary, marginTop: 10, fontWeight: "700" },
});
