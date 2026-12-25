import {usePrivateOrderAccount} from "../src/use-private-order-account";
import { useCallback, useRef, useState } from "react";
import {
  View, Text, FlatList, StyleSheet, RefreshControl, Pressable, ActivityIndicator,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { colors, fonts } from "../src/theme";
import { ApiError } from "../src/request";
import { confirmCollected, listBookings, type CustomerBooking } from "../src/api";
import { customerOrderLine, isOpenOrder, canConfirmCollection, canReviewCustomerPayment, paymentReviewHeld } from "../src/customer-order-status";

/**
 * Your orders, as the website's /orders lists them: what is in progress first,
 * in words rather than status codes, and the one thing each order needs from
 * you -- paying, or saying you have collected it -- on the order itself.
 *
 * This list used to show "GROCERY · PENDING" and an address arrow for every
 * order, with no way into one: tracking needed its id typed in by hand.
 */

const POLL_MS = 10_000;

function placed(createdAt: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(createdAt).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
}

export default function OrdersScreen() {
  const account=usePrivateOrderAccount();
  if (!account) return <View style={{flex:1,justifyContent:"center",alignItems:"center"}}><ActivityIndicator color={colors.primary}/></View>;
  return <AccountOrdersScreen subject={account.id} key={account.generation}/>;
}
function AccountOrdersScreen({subject}:{subject:string|null}) {
  const [items, setItems] = useState<CustomerBooking[]>([]);
  const [tab, setTab] = useState<"active" | "history">("active");
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const collectingRef = useRef(false);
  const [actionError,setActionError] = useState<string|null>(null);

  const readRevision=useRef(0);
  const load = useCallback(async () => {
    const revision=++readRevision.current;
    try {
      const next=await listBookings(subject);
      if(revision!==readRevision.current)return;
      setItems(next);
      setError(null);
      setSignedOut(false);
    } catch (e) {
      if(revision!==readRevision.current)return;
      if (e instanceof ApiError && e.status === 401) {
        setSignedOut(true);
        setItems([]);
      } else {
        setItems([]);
        setError(e instanceof Error ? e.message : "Your orders could not be refreshed. Please try again.");
      }
    } finally {
      if(revision===readRevision.current)setLoaded(true);
    }
  }, [subject]);

  // While in front, as the website's list does: a paid order moving along
  // should not need a pull to show it.
  useFocusEffect(useCallback(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {readRevision.current++;clearInterval(timer);};
  }, [load]));

  async function collected(id: string) {
    if (collectingRef.current || error || signedOut || !canConfirmCollection(items.find(item => item.id === id))) return;
    collectingRef.current = true;
    setBusyId(id);
    setActionError(null);
    setItems(rows=>rows.map(b=>b.id===id?{...b,canConfirmCollection:false}:b));
    try {
      await confirmCollected(id,subject);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not verify collection. Refresh before trying again.");
      await load();
    } finally {
      collectingRef.current = false; setBusyId(null);
    }
  }

  const shown = items.filter((b) => (tab === "active" ? isOpenOrder(b) : !isOpenOrder(b)));

  if (!loaded) {
    return (
      <View style={[styles.root, styles.centre]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (signedOut) {
    return (
      <View style={[styles.root, styles.list]}>
        <View style={styles.card}>
          <Text style={styles.heading}>Your orders</Text>
          <Text style={styles.sub}>Sign in to see your requests, payment status and delivery updates.</Text>
          <Pressable style={styles.primary} onPress={() => router.push("/account")} accessibilityRole="button">
            <Text style={styles.primaryText}>Sign in</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={shown}
        keyExtractor={(i) => i.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }}
            tintColor={colors.primary}
          />
        }
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.tabs} accessibilityRole="tablist">
              {(["active", "history"] as const).map((t) => (
                <Pressable
                  key={t}
                  style={[styles.tab, tab === t && styles.tabOn]}
                  onPress={() => setTab(t)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === t }}
                >
                  <Text style={[styles.tabText, tab === t && styles.tabTextOn]}>{t === "active" ? "In progress" : "History"}</Text>
                </Pressable>
              ))}
            </View>
            {actionError && <Text style={styles.error} accessibilityRole="alert">{actionError}</Text>}
            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.error} accessibilityRole="alert">{error}</Text>
                <Pressable onPress={() => void load()} accessibilityRole="button">
                  <Text style={styles.retry}>Try again</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          !error ? (
            <Text style={styles.empty}>
              {tab === "active"
                ? "Nothing in motion just yet. Ask Noah or explore what is near you."
                : "Completed and cancelled orders appear here."}
            </Text>
          ) : null
        }
        renderItem={({ item }) => {
          const collection = item.fulfillment === "collection";
          const readyToCollect = !error && canConfirmCollection(item);
          const payable = canReviewCustomerPayment(item);
          return (
            <Pressable
              style={styles.card}
              onPress={() => router.push({ pathname: "/track", params: { id: item.id } })}
              accessibilityRole="button"
              accessibilityLabel={`${customerOrderLine({...item,canConfirmCollection:readyToCollect})} Open this order.`}
            >
              <View style={styles.row}>
                <Text style={styles.type}>{item.vendor?.businessName ?? (item.type === "RIDE" ? "Ride" : "Order")}</Text>
                <Text style={styles.total}>R {Number(item.total).toFixed(2)}</Text>
              </View>
              <Text style={styles.status}>{customerOrderLine({...item,canConfirmCollection:readyToCollect})}</Text>
              {!paymentReviewHeld(item)&&item.status === "CANCELLED" && (item.paymentStatus === "PAID" || item.paymentStatus === "REFUNDED") ? (
                <Text style={styles.sub}>
                  {item.paymentStatus === "REFUNDED" ? "Refund sent to your bank. Your bank decides when it shows." : "We're arranging your refund."}
                </Text>
              ) : null}
              <Text style={styles.meta}>
                {collection ? "Collection" : item.dropoff?.address ?? (item.type === "RIDE" ? "Ride" : "Delivery")} · {placed(item.createdAt)} · Ref {item.id.slice(0, 10)}
              </Text>
              {readyToCollect ? (
                <Pressable
                  style={styles.primary}
                  onPress={() => void collected(item.id)}
                  disabled={busyId !== null}
                  accessibilityRole="button"
                >
                  {busyId === item.id ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.primaryText}>I have collected my order</Text>}
                </Pressable>
              ) : null}
              {payable ? (
                <Pressable
                  style={styles.primary}
                  onPress={() => router.push({ pathname: "/checkout", params: { bookingId: item.id } })}
                  accessibilityRole="button"
                >
                  <Text style={styles.primaryText}>
                    {item.paymentStatus === "FAILED" ? "Try paying again" : item.paymentStatus === "PENDING" ? "Continue payment" : "Pay now"}
                  </Text>
                </Pressable>
              ) : null}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centre: { alignItems: "center", justifyContent: "center" },
  list: { padding: 16, flexGrow: 1 },
  header: { gap: 10, marginBottom: 10 },
  heading: { color: colors.text, fontSize: 20, fontFamily: fonts.bold },
  sub: { color: colors.muted, fontSize: 13, lineHeight: 19, fontFamily: fonts.regular },
  tabs: { flexDirection: "row", gap: 8 },
  tab: {
    minHeight: 40, paddingHorizontal: 14, borderRadius: 20, justifyContent: "center",
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  tabOn: { borderColor: colors.primary },
  tabText: { color: colors.muted, fontSize: 13, fontFamily: fonts.medium },
  tabTextOn: { color: colors.primary },
  empty: { color: colors.muted, textAlign: "center", marginTop: 40, lineHeight: 20, fontFamily: fonts.regular },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 10,
    gap: 4,
  },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  type: { color: colors.text, fontSize: 16, flexShrink: 1, fontFamily: fonts.bold },
  status: { color: colors.text, fontSize: 14, lineHeight: 20, fontFamily: fonts.medium },
  total: { color: colors.primary, fontSize: 16, fontFamily: fonts.extrabold },
  meta: { color: colors.muted, fontSize: 12, fontFamily: fonts.regular },
  primary: {
    marginTop: 10, backgroundColor: colors.primary, borderRadius: 12, minHeight: 44,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 14,
  },
  primaryText: { color: colors.onPrimary, fontSize: 14, fontFamily: fonts.bold },
  errorBox: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  error: { color: colors.danger, fontFamily: fonts.semibold },
  retry: { color: colors.primary, marginTop: 10, fontFamily: fonts.bold },
});
