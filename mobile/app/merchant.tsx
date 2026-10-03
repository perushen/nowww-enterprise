import { useCallback, useState } from "react";
import {
  View, Text, Pressable, StyleSheet, ActivityIndicator, FlatList, RefreshControl,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { colors, fonts } from "../src/theme";
import { acknowledgeOrder, merchantDashboard, type MerchantOrder } from "../src/api";
import { merchantOrderLabel, placedAgo, waitingForMerchant } from "../src/merchant-orders";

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

const POLL_MS = 10_000;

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

  // While the screen is open, look again every few seconds, as the web
  // portal does. It used to load only on opening or a pull, so a merchant
  // watching this screen never saw a new paid order arrive.
  useFocusEffect(useCallback(() => {
    void load();
    const poll = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(poll);
  }, [load]));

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
  // Paid orders waiting for the merchant first; the rest in the server's order.
  const waiting = orders.filter(waitingForMerchant);
  const sorted = [...waiting, ...orders.filter((o) => !waitingForMerchant(o))];

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={sorted}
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
          {approved && waiting.length > 0 ? (
            <Text style={styles.waiting} accessibilityLiveRegion="polite">
              {waiting.length === 1 ? "A paid order is waiting for you." : `${waiting.length} paid orders are waiting for you.`} The customer has paid; start preparing to let them know.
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
        // Only a paid order can be started; offering it on an unpaid one only
        // invited a refusal.
        const next = item.merchantStatus === "PENDING" && !waitingForMerchant(item) ? undefined : NEXT[item.merchantStatus];
        return (
          <View style={styles.card}>
            <View style={styles.rowTop}>
              <Text style={styles.orderId}>Ref {item.id.slice(-6).toUpperCase()}</Text>
              <Text style={styles.total}>R {item.total.toFixed(2)}</Text>
            </View>
            {/* Paid or not is the thing a merchant most needs to see before
                they start spending time on an order. */}
            <Text style={item.paymentStatus === "PAID" ? styles.paid : styles.unpaid}>
              {merchantOrderLabel(item)}
            </Text>
            <Text style={styles.muted}>
              {item.fulfillment === "delivery" ? "Delivery" : "Collection"}{item.createdAt ? ` · placed ${placedAgo(item.createdAt)}` : ""}
            </Text>

            {approved && next ? (
              <Pressable
                style={[styles.button, busyId === item.id && styles.busy]}
                onPress={() => void move(item, next.action)}
                disabled={Boolean(busyId)}
                accessibilityRole="button"
              >
                {busyId === item.id ? (
                  <ActivityIndicator color={colors.onPrimary} />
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
  heading: { color: colors.text, fontSize: 22, fontFamily: fonts.bold },
  pending: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  muted: { color: colors.muted, fontSize: 13, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, fontFamily: fonts.regular },
  card: {
    backgroundColor: colors.surface, borderRadius: 14, padding: 16, gap: 4,
    borderWidth: 1, borderColor: colors.border,
  },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  orderId: { color: colors.text, fontSize: 15, fontFamily: fonts.bold },
  total: { color: colors.primary, fontSize: 17, fontFamily: fonts.bold },
  paid: { color: colors.primary, fontSize: 13, fontFamily: fonts.semibold },
  unpaid: { color: colors.muted, fontSize: 13, fontFamily: fonts.regular },
  waiting: { color: colors.warning, fontSize: 15, lineHeight: 21, marginTop: 6, fontFamily: fonts.semibold },
  button: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 12,
    alignItems: "center", justifyContent: "center", marginTop: 10, minHeight: 48,
  },
  busy: { opacity: 0.7 },
  buttonLabel: { color: colors.onPrimary, fontSize: 15, fontFamily: fonts.bold },
});
