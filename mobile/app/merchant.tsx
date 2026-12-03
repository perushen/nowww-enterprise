import { useCallback, useRef, useState } from "react";
import {
  View, Text, Pressable, StyleSheet, ActivityIndicator, FlatList, RefreshControl,
} from "react-native";
import { router } from "expo-router";
import { colors, fonts } from "../src/theme";
import { ApiError } from "../src/request";
import { useDashboardPoll } from "../src/use-dashboard-poll";
import {
  acknowledgeOrder, confirmPrices, merchantDashboard, merchantPayouts, notifications, renewCode,
  type InboxNotification, type MerchantOrder, type MerchantPayouts, type MerchantVendor,
} from "../src/api";
import { chatApi } from "../src/chat-api";
import { registerForPush } from "../src/push";
import { merchantOrderLabel, placedAgo, waitingForMerchant } from "../src/merchant-orders";

/**
 * A merchant's shop, from the phone: the same endpoints and the same rules as
 * the website's console (app/merchant/page.tsx).
 *
 * What a store needs, in the order it needs it: paid orders waiting for it,
 * then where the store stands (a pilot proposal is not live, and is told so
 * rather than shown "approved" while every order is refused), the prices
 * still to confirm, alerts, payouts, and every order with what was in it.
 *
 * The buttons move an order along and the server decides whether the move is
 * allowed; this screen does not reason about the sequence itself.
 *
 * The order list carries what was ordered and nothing about where the
 * customer lives: the server stopped sending the drop-off and the route, and
 * nothing here reads them.
 */

const NEXT: Record<string, { action: "prepare" | "ready"; label: string } | undefined> = {
  PENDING: { action: "prepare", label: "Accept & prepare" },
  PREPARING: { action: "ready", label: "Mark ready" },
};

const rand = (cents: number) => `R ${(cents / 100).toFixed(2)}`;
const PAYOUT_STATUS: Record<MerchantPayouts["recent"][number]["status"], string> = {
  PENDING: "On its way", RECORDED: "Paid", REVERSED: "Did not arrive — reversed",
};

/** Where the store stands, in the website console's words. */
function standing(vendor: MerchantVendor | null) {
  if (!vendor) return "";
  // Checked first: a pilot proposal is approved to be shown, and was told it
  // was live while checkout refused every order.
  if (vendor.proposalOnly) return "Pilot proposal — not taking orders yet. Your NOWWW operator switches your store live once your documents, pickup and prices are confirmed.";
  switch (vendor.approvalStatus) {
    case "APPROVED": return "Approved by NOWWW — your catalogue is live.";
    case "SUSPENDED": return "Account suspended. Contact your NOWWW operator.";
    case "REJECTED": return "Application not approved. Contact your NOWWW operator.";
    default: return "Application submitted — awaiting NOWWW approval. Your catalogue is not yet visible to customers.";
  }
}

function itemsOf(order: MerchantOrder) {
  return order.aiAgentLog?.items?.map((i) => `${i.quantity} × ${i.name}`).join(", ") ?? "";
}

export default function MerchantScreen() {
  const [orders, setOrders] = useState<MerchantOrder[]>([]);
  const [shop, setShop] = useState<MerchantVendor | null>(null);
  const [metrics, setMetrics] = useState<{ weekDemand: number; weekGmvPaid: number } | null>(null);
  const [alerts, setAlerts] = useState<InboxNotification[]>([]);
  const [payouts, setPayouts] = useState<MerchantPayouts | null>(null);
  const [selected, setSelected] = useState<Map<string, number>>(new Map());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Who is signed in has no shop: signed out (401), or not a store (403). */
  const [noShop, setNoShop] = useState<"signed-out" | "not-a-store" | null>(null);
  const pushAsked = useRef(false);

  const resetAccount = useCallback(() => {
    setShop(null); setOrders([]); setMetrics(null); setAlerts([]); setPayouts(null);
    setSelected(new Map()); setBusyId(null); setError(null); setNotice(null);
    setSyncError(null); setNoShop(null); setLoading(true); setRefreshing(false);
    pushAsked.current = false;
  }, []);

  const load = useCallback(async (signal: AbortSignal, current: () => boolean) => {
    try {
      const [shopResult, inboxResult, payoutResult] = await Promise.allSettled([
        merchantDashboard(signal), notifications(12, signal), merchantPayouts(signal),
      ]);
      if (!current()) return;
      const denied = [shopResult, inboxResult, payoutResult].find((r) =>
        r.status === "rejected" && r.reason instanceof ApiError && (r.reason.status === 401 || r.reason.status === 403));
      if (denied?.status === "rejected") {
        const e = denied.reason as ApiError;
        if (e.status === 401 || e.status === 403) {
          // Auth/role failures always clear private orders, codes and payouts.
          setShop(null); setOrders([]); setMetrics(null); setAlerts([]); setPayouts(null);
          setError(null); setNotice(null); setSyncError(null); setSelected(new Map());
          setNoShop(e.status === 401 ? "signed-out" : "not-a-store");
          setLoading(false);
          return;
        }
      }
      const failures: string[] = [];
      if (shopResult.status === "fulfilled") {
        setShop(shopResult.value.vendor); setOrders(shopResult.value.recentDemand);
        setMetrics(shopResult.value.metrics); setNoShop(null);
        if (!pushAsked.current) {
          pushAsked.current = true;
          void registerForPush("merchant", { signal, current }).catch(() => undefined);
        }
      } else failures.push("Orders and catalogue could not update.");
      if (inboxResult.status === "fulfilled") {
        setAlerts(inboxResult.value.notifications.filter((n) => n.type === "ORDER_PLACED" || n.type === "ORDER_PAID" || !n.read).slice(0, 8));
      } else failures.push("Order alerts could not update.");
      if (payoutResult.status === "fulfilled") setPayouts(payoutResult.value);
      else failures.push("Payouts could not update.");
      // A poll changes read status only. A failed action remains visible.
      setSyncError(failures.length ? `${failures.join(" ")} Some information may be out of date.` : null);
      setLoading(false);
    } catch {
      if (current()) { setSyncError("Dashboard updates are unavailable. Check your connection and retry."); setLoading(false); }
    }
  }, []);
  const sync = useDashboardPoll(load, resetAccount);

  async function refresh() {
    if (busyId) return;
    setRefreshing(true);
    await sync.refresh();
    setRefreshing(false);
  }

  async function move(order: MerchantOrder, action: "prepare" | "ready") {
    const actionVersion = sync.beginAction();
    if (actionVersion === null) return;
    setBusyId(order.id);
    setError(null);
    try {
      await acknowledgeOrder(order.id, action, sync.capture().signal);
      if (!sync.isCurrent(actionVersion)) return;
    } catch (e) {
      // The server refuses a move that is out of sequence or unpaid, and its
      // reason is more useful than anything this screen could guess.
      if (sync.isCurrent(actionVersion)) setError(e instanceof Error ? e.message : "That order could not be updated");
    } finally {
      if (sync.isCurrent(actionVersion)) setBusyId(null);
      await sync.finishAction(actionVersion);
    }
  }

  async function newPickupCode(order: MerchantOrder) {
    const actionVersion = sync.beginAction();
    if (actionVersion === null) return;
    setBusyId(order.id);
    setError(null);
    try {
      await renewCode(order.id, "pickup", sync.capture().signal);
      if (!sync.isCurrent(actionVersion)) return;
    } catch (e) {
      if (sync.isCurrent(actionVersion)) setError(e instanceof Error ? e.message : "Could not renew the pickup code");
    } finally {
      if (sync.isCurrent(actionVersion)) setBusyId(null);
      await sync.finishAction(actionVersion);
    }
  }

  async function message(order: MerchantOrder) {
    const actionVersion = sync.beginAction();
    if (actionVersion === null) return;
    setBusyId(order.id);
    setError(null);
    try {
      const { conversation } = await chatApi.open(order.id, "CUSTOMER_MERCHANT", sync.capture().signal);
      if (sync.isCurrent(actionVersion)) router.push({ pathname: "/chat", params: { id: conversation.id } });
    } catch (e) {
      if (sync.isCurrent(actionVersion)) setError(e instanceof Error ? e.message : "Could not open the conversation");
    } finally {
      if (sync.isCurrent(actionVersion)) setBusyId(null);
      await sync.finishAction(actionVersion);
    }
  }

  const unconfirmed = (shop?.products ?? []).filter((p) => p.priceConfirmed === false);
  const chosen = unconfirmed.filter((p) => selected.get(p.id) === p.price);

  async function confirmChecked() {
    if (!chosen.length) return;
    const actionVersion = sync.beginAction();
    if (actionVersion === null) return;
    setBusyId("prices");
    setError(null);
    setNotice(null);
    try {
      const { confirmed } = await confirmPrices(chosen.map(({ id, price }) => ({ id, price })), sync.capture().signal);
      if (!sync.isCurrent(actionVersion)) return;
      setNotice(confirmed === chosen.length ? `${confirmed} ${confirmed === 1 ? "price" : "prices"} confirmed.` : `${confirmed} of ${chosen.length} prices confirmed. Review the updated catalogue.`);
      setSelected(new Map());
    } catch (e) {
      if (sync.isCurrent(actionVersion)) setError(e instanceof Error ? e.message : "Prices could not be confirmed");
    } finally {
      if (sync.isCurrent(actionVersion)) setBusyId(null);
      await sync.finishAction(actionVersion);
    }
  }

  if (loading) {
    return (
      <View style={[styles.root, styles.centre]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (noShop) {
    return (
      <View style={[styles.root, styles.content]}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            {noShop === "signed-out" ? "Sign in to see your shop" : "This is for store owners"}
          </Text>
          <Text style={styles.muted}>
            {noShop === "signed-out"
              ? "Your shop's orders, prices and payouts appear here once you sign in with the store owner's account."
              : "The account signed in on this phone does not run a store on NOWWW. Store owners sign in with their own account to see orders and payouts."}
          </Text>
          <Pressable style={styles.button} onPress={() => router.push("/account")} accessibilityRole="button">
            <Text style={styles.buttonLabel}>Your account</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // A pilot proposal is approved to be shown, not to fulfil: the server
  // refuses every move on its orders, so none is offered.
  const approved = shop?.approvalStatus === "APPROVED" && !shop.proposalOnly;
  // Paid orders waiting for the merchant first; the rest in the server's order.
  const waiting = orders.filter(waitingForMerchant);
  const sorted = [...waiting, ...orders.filter((o) => !waitingForMerchant(o))];

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={sorted}
      keyExtractor={(o) => o.id}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} enabled={!busyId} tintColor={colors.primary} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text style={styles.heading}>{shop?.businessName ?? "Your shop"}</Text>

          {error ? (
            <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
              {error}
            </Text>
          ) : null}

          {syncError ? (
            <View style={styles.card} accessibilityRole="alert">
              <Text style={styles.error}>{syncError}</Text>
              <Pressable style={styles.secondary} onPress={() => void refresh()} disabled={Boolean(busyId) || refreshing} accessibilityRole="button">
                <Text style={styles.secondaryLabel}>{refreshing ? "Updating…" : "Retry updates"}</Text>
              </Pressable>
            </View>
          ) : null}

          {approved && waiting.length > 0 ? (
            <View style={[styles.card, styles.alertCard]} accessibilityRole="alert">
              <Text style={styles.waiting} accessibilityLiveRegion="polite">
                {waiting.length === 1 ? "A paid order is waiting for you" : `${waiting.length} paid orders are waiting for you`}
              </Text>
              <Text style={styles.body}>The customer has paid. Accept to start preparing, and they are told straight away.</Text>
              {waiting.map((order) => (
                <View key={order.id} style={styles.waitingRow}>
                  <View style={styles.grow}>
                    <Text style={styles.bodyStrong}>{itemsOf(order) || "Order"}</Text>
                    <Text style={styles.muted}>
                      R {order.total.toFixed(2)} · {order.fulfillment === "delivery" ? "Delivery" : "Collection"}{order.createdAt ? ` · placed ${placedAgo(order.createdAt)}` : ""}
                    </Text>
                  </View>
                  <Pressable
                    style={[styles.smallButton, busyId === order.id && styles.busy]}
                    onPress={() => void move(order, "prepare")}
                    disabled={Boolean(busyId)}
                    accessibilityRole="button"
                  >
                    <Text style={styles.buttonLabel}>Accept & prepare</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}

          {/* Not drawn until the shop has loaded: it was an empty box. */}
          {shop ? (
            <View style={styles.card}>
              <Text style={styles.body}>{standing(shop)}</Text>
              {shop.approvalNote ? <Text style={styles.muted}>Operator note: {shop.approvalNote}</Text> : null}
              {metrics ? (
                <Text style={styles.muted}>
                  {metrics.weekDemand} orders this week · R {metrics.weekGmvPaid.toFixed(2)} paid
                </Text>
              ) : null}
            </View>
          ) : null}

          {unconfirmed.length ? (
            <View style={styles.card} accessibilityLabel="Confirm your prices">
              <Text style={styles.cardTitle}>Confirm your prices</Text>
              <Text style={styles.muted}>
                These prices were entered for you and have not been confirmed by your store, so customers cannot order them yet.
                Select each price you have checked against your shelf. You can correct prices in the web merchant portal.
              </Text>
              {unconfirmed.map((p) => {
                const on = selected.get(p.id) === p.price;
                return (
                  <Pressable
                    key={p.id}
                    style={styles.priceRow}
                    onPress={() => setSelected((prev) => {
                      const next = new Map(prev);
                      if (next.get(p.id) === p.price) next.delete(p.id); else next.set(p.id, p.price);
                      return next;
                    })}
                    disabled={Boolean(busyId)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on, disabled: Boolean(busyId) }}
                  >
                    <Text style={on ? styles.tickOn : styles.tickOff}>{on ? "☑" : "☐"}</Text>
                    <Text style={[styles.body, styles.grow]}>{p.name}</Text>
                    <Text style={styles.bodyStrong}>R {p.price.toFixed(2)}</Text>
                  </Pressable>
                );
              })}
              <Pressable
                style={[styles.button, (!chosen.length || busyId === "prices") && styles.busy]}
                onPress={() => void confirmChecked()}
                disabled={!chosen.length || Boolean(busyId)}
                accessibilityRole="button"
              >
                <Text style={styles.buttonLabel}>
                  {busyId === "prices" ? "Confirming…" : chosen.length ? `Confirm ${chosen.length} ${chosen.length === 1 ? "price" : "prices"}` : "Select prices to confirm"}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {notice ? <Text style={styles.ok} accessibilityRole="alert">{notice}</Text> : null}

          {alerts.length ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Live order alerts</Text>
              {alerts.map((a) => (
                <Text key={a.id} style={styles.muted}>
                  <Text style={styles.bodyStrong}>{a.title}</Text> — {a.body}
                </Text>
              ))}
            </View>
          ) : null}

          {/* A pilot proposal has sold nothing, so it has nothing to be paid. */}
          {!shop?.proposalOnly && payouts ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Your payouts</Text>
              <View style={styles.figures}>
                <View style={styles.figure}><Text style={styles.muted}>Ready to pay you</Text><Text style={styles.amount}>{rand(Math.max(0, payouts.balance.readyCents))}</Text></View>
                <View style={styles.figure}><Text style={styles.muted}>From orders in progress</Text><Text style={styles.amountPlain}>{rand(payouts.balance.unsettledCents)}</Text></View>
                <View style={styles.figure}><Text style={styles.muted}>On its way to your bank</Text><Text style={styles.amountPlain}>{rand(payouts.balance.inFlightCents)}</Text></View>
                <View style={styles.figure}><Text style={styles.muted}>Paid to you so far</Text><Text style={styles.amountPlain}>{rand(payouts.balance.paidCents)}</Text></View>
              </View>
              <Text style={styles.muted}>For your goods on completed orders, from NOWWW’s own books. Money from an order in progress becomes ready once it is delivered or collected.</Text>
              {payouts.recent.map((p) => (
                <Text key={p.reference} style={styles.muted}>
                  {new Date(p.paidAt).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })} · ref {p.reference} · <Text style={styles.bodyStrong}>{rand(p.amountCents)}</Text> · {PAYOUT_STATUS[p.status]}
                </Text>
              ))}
            </View>
          ) : null}

          <Text style={styles.cardTitle}>Orders</Text>
        </View>
      }
      ListEmptyComponent={
        error || syncError ? null : (
          <Text style={styles.muted}>
            No orders yet. They appear here as customers place them.
          </Text>
        )
      }
      renderItem={({ item }) => {
        // Only a paid order can be started; offering it on an unpaid one only
        // invited a refusal.
        const next = item.merchantStatus === "PENDING" && !waitingForMerchant(item) ? undefined : NEXT[item.merchantStatus];
        const label = next?.action === "ready"
          ? item.fulfillment === "delivery" ? "Ready for pickup" : "Ready for collection"
          : next?.label;
        const items = itemsOf(item);
        const open = !["CANCELLED", "COMPLETED"].includes(item.status);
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
            {items ? <Text style={styles.body}>{items}</Text> : null}
            <Text style={styles.muted}>
              {item.fulfillment === "delivery" ? "Delivery" : "Collection"}{item.createdAt ? ` · placed ${placedAgo(item.createdAt)}` : ""}
            </Text>
            {/* The General shows this at the counter; it proves the right person is collecting. */}
            {item.fulfillment === "delivery" && item.merchantStatus === "READY" && item.pickupCode && open ? (
              <View style={styles.codeRow}>
                <Text style={styles.body}>
                  Pickup code <Text style={styles.code}>{item.pickupCode}</Text>. Share it only with your assigned General at handover.
                </Text>
                <Pressable style={{ minHeight: 44, justifyContent: "center" }} onPress={() => void newPickupCode(item)} disabled={Boolean(busyId)} accessibilityRole="button">
                  <Text style={styles.link}>Refresh pickup code</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.actions}>
              {approved && next ? (
                <Pressable
                  style={[styles.button, styles.grow, busyId === item.id && styles.busy]}
                  onPress={() => void move(item, next.action)}
                  disabled={Boolean(busyId)}
                  accessibilityRole="button"
                >
                  {busyId === item.id ? (
                    <ActivityIndicator color={colors.onPrimary} />
                  ) : (
                    <Text style={styles.buttonLabel}>{label}</Text>
                  )}
                </Pressable>
              ) : null}
              {/* "We are out of the 2l, is 1l alright" — the question that otherwise becomes a refund. */}
              {item.paymentStatus === "PAID" && open ? (
                <Pressable style={styles.secondary} onPress={() => void message(item)} disabled={Boolean(busyId)} accessibilityRole="button">
                  <Text style={styles.secondaryLabel}>Message</Text>
                </Pressable>
              ) : null}
            </View>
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
  header: { gap: 12, marginBottom: 4 },
  heading: { color: colors.text, fontSize: 22, fontFamily: fonts.bold },
  cardTitle: { color: colors.text, fontSize: 17, fontFamily: fonts.bold },
  body: { color: colors.text, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  bodyStrong: { color: colors.text, fontSize: 14, fontFamily: fonts.semibold },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 19, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, fontFamily: fonts.regular },
  ok: { color: colors.primary, fontSize: 14, fontFamily: fonts.semibold },
  card: {
    backgroundColor: colors.surface, borderRadius: 14, padding: 16, gap: 6,
    borderWidth: 1, borderColor: colors.border,
  },
  alertCard: { borderWidth: 2, borderColor: colors.warning },
  waiting: { color: colors.warning, fontSize: 16, lineHeight: 22, fontFamily: fonts.bold },
  waitingRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 6 },
  grow: { flex: 1 },
  priceRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  tickOn: { color: colors.primary, fontSize: 20, fontFamily: fonts.regular },
  tickOff: { color: colors.muted, fontSize: 20, fontFamily: fonts.regular },
  figures: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginVertical: 4 },
  figure: { minWidth: "45%", flexGrow: 1 },
  amount: { color: colors.primary, fontSize: 17, fontFamily: fonts.bold },
  amountPlain: { color: colors.text, fontSize: 17, fontFamily: fonts.bold },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  orderId: { color: colors.text, fontSize: 15, fontFamily: fonts.bold },
  total: { color: colors.primary, fontSize: 17, fontFamily: fonts.bold },
  paid: { color: colors.primary, fontSize: 13, fontFamily: fonts.semibold },
  unpaid: { color: colors.muted, fontSize: 13, fontFamily: fonts.regular },
  codeRow: { gap: 4, marginTop: 4 },
  code: { color: colors.text, fontSize: 16, letterSpacing: 2, fontFamily: fonts.bold },
  link: { color: colors.primary, fontSize: 14, fontFamily: fonts.semibold },
  actions: { flexDirection: "row", gap: 10, marginTop: 10 },
  button: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14,
    alignItems: "center", justifyContent: "center", minHeight: 48,
  },
  smallButton: {
    backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 12,
    alignItems: "center", justifyContent: "center", minHeight: 44,
  },
  secondary: {
    borderRadius: 12, paddingHorizontal: 16, minHeight: 48, borderWidth: 1, borderColor: colors.borderStrong,
    alignItems: "center", justifyContent: "center",
  },
  secondaryLabel: { color: colors.text, fontSize: 15, fontFamily: fonts.semibold },
  busy: { opacity: 0.6 },
  buttonLabel: { color: colors.onPrimary, fontSize: 15, fontFamily: fonts.bold },
});
