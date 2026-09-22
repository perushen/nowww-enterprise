import { useCallback, useState } from "react";
import {
  View, Text, Pressable, StyleSheet, ActivityIndicator, FlatList, RefreshControl,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { colors } from "../src/theme";
import { acknowledgeOrder, merchantDashboard, type MerchantOrder } from "../src/api";

/**
 * A merchant's shop, from the phone.
 *
 * A VENDOR could register from this app and then had nowhere to go -- the app
 * offered to make somebody a merchant and could not show them a single order.
 * This is the same two endpoints the web console uses, not a second idea of
 * what a merchant does.
 *
 * The two buttons move an order along and the server decides whether the move
 * is allowed; this screen does not reason about the sequence itself. A shop
 * that is not approved yet is told so rather than shown controls that will be
 * refused.
 */

const NEXT: Record<string, { action: "prepare" | "ready"; label: string } | undefined> = {
  PENDING: { action: "prepare", label: "Start preparing" },
  PREPARING: { action: "ready", label: "Mark ready" },
};

export default function MerchantScreen() {
  const [orders, setOrders] = useState<MerchantOrder[]>([]);
  const [shop, setShop] = useState<{ businessName: string; approvalStatus: string } | null>(null);
  const [metrics, setMetrics] = useState<{ weekDemand: number; weekGmvPaid: number } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await merchantDashboard();
      setShop(data.vendor);
      setOrders(data.recentDemand);
      setMetrics(data.metrics);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your shop");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function move(order: MerchantOrder, action: "prepare" | "ready") {
    setBusyId(order.id);
    setError(null);
    try {
      await acknowledgeOrder(order.id, action);
      await load();
    } catch (e) {
      // The server refuses a move that is out of sequence or unpaid, and its
      // reason is more useful than anything this screen could guess.
      setError(e instanceof Error ? e.message : "That order could not be updated");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <View style={[styles.root, styles.centre]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const approved = shop?.approvalStatus === "APPROVED";

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={orders}
      keyExtractor={(o) => o.id}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={colors.primary} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text style={styles.heading}>{shop?.businessName ?? "Your shop"}</Text>
          {!approved ? (
            <Text style={styles.pending}>
              This shop is awaiting NOWWW approval. Orders cannot be accepted yet.
            </Text>
          ) : metrics ? (
            <Text style={styles.muted}>
              {metrics.weekDemand} orders this week · R {metrics.weekGmvPaid.toFixed(2)} paid
            </Text>
          ) : null}
          {error ? (
            <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        error ? null : (
          <Text style={styles.muted}>
            No orders yet. They appear here as customers place them.
          </Text>
        )
      }
      renderItem={({ item }) => {
        const next = NEXT[item.merchantStatus];
        return (
          <View style={styles.card}>
            <View style={styles.rowTop}>
              <Text style={styles.orderId}>#{item.id.slice(0, 8)}</Text>
              <Text style={styles.total}>R {item.total.toFixed(2)}</Text>
            </View>
            <Text style={styles.muted}>
              {item.type} · {item.fulfillment} · {item.merchantStatus}
            </Text>
            {/* Paid or not is the thing a merchant most needs to see before
                they start spending time on an order. */}
            <Text style={item.paymentStatus === "PAID" ? styles.paid : styles.unpaid}>
              {item.paymentStatus === "PAID" ? "Paid" : `Payment ${item.paymentStatus.toLowerCase()}`}
            </Text>

            {approved && next ? (
              <Pressable
                style={[styles.button, busyId === item.id && styles.busy]}
                onPress={() => void move(item, next.action)}
                disabled={Boolean(busyId)}
                accessibilityRole="button"
              >
                {busyId === item.id ? (
                  <ActivityIndicator color="#000" />
                ) : (
                  <Text style={styles.buttonLabel}>{next.label}</Text>
                )}
              </Pressable>
            ) : null}
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centre: { alignItems: "center", justifyContent: "center" },
  content: { padding: 16, gap: 12 },
  header: { gap: 6, marginBottom: 4 },
  heading: { color: colors.text, fontSize: 22, fontWeight: "700" },
  pending: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  muted: { color: colors.muted, fontSize: 13 },
  error: { color: colors.danger, fontSize: 14 },
  card: {
    backgroundColor: colors.surface, borderRadius: 14, padding: 16, gap: 4,
    borderWidth: 1, borderColor: colors.border,
  },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  orderId: { color: colors.text, fontSize: 15, fontWeight: "700" },
  total: { color: colors.primary, fontSize: 17, fontWeight: "700" },
  paid: { color: colors.primary, fontSize: 13, fontWeight: "600" },
  unpaid: { color: colors.muted, fontSize: 13 },
  button: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 12,
    alignItems: "center", justifyContent: "center", marginTop: 10, minHeight: 48,
  },
  busy: { opacity: 0.7 },
  buttonLabel: { color: "#000", fontWeight: "700", fontSize: 15 },
});
