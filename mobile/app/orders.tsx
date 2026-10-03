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
import { colors, fonts } from "../src/theme";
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
  empty: { color: colors.muted, textAlign: "center", marginTop: 40, fontFamily: fonts.regular },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 10,
  },
  row: { flexDirection: "row", justifyContent: "space-between" },
  type: { color: colors.text, fontSize: 16, fontFamily: fonts.bold },
  status: { color: colors.primary, fontSize: 12, fontFamily: fonts.semibold },
  route: { color: colors.muted, marginTop: 8, fontSize: 13, fontFamily: fonts.regular },
  total: { color: colors.primary, marginTop: 10, fontSize: 18, fontFamily: fonts.extrabold },
  meta: { color: colors.muted, fontSize: 11, marginTop: 4, fontFamily: fonts.regular },
  errorBox: {
    margin: 16,
    padding: 14,
    borderRadius: 12,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  error: { color: colors.danger, fontFamily: fonts.semibold },
  hint: { color: colors.muted, fontSize: 12, marginTop: 6, fontFamily: fonts.regular },
  retry: { color: colors.primary, marginTop: 10, fontFamily: fonts.bold },
});
