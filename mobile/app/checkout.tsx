import { useCallback, useRef, useState } from "react";
import {
  View, Text, Pressable, StyleSheet, ActivityIndicator, ScrollView, Linking, RefreshControl, AppState,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, router } from "expo-router";
import { colors, fonts } from "../src/theme";
import { ApiError, request } from "../src/request";
import { checkout, getBooking, verifyPayment, type CheckoutOpened, type CustomerBooking } from "../src/api";
import { customerOrderLine } from "../src/customer-order-status";
import { currentSession, supabase } from "../src/session";
import { awaitWithSignal, requestSignal } from "../src/request-signal";
import { safeX402CheckoutUrl } from "../../lib/checkout-url";
import { API_BASE } from "../src/api-base";

/**
 * Paying for an order.
 *
 * The server prices the booking and the client never sends a payment amount.
 * This screen separates its validated integer order total, credit and amount
 * remaining for review; that arithmetic cannot change the provider charge.
 * A legacy float is labelled only as the order total, not as proof of what
 * remains to be charged.
 *
 * The provider's page opens in the system browser rather than a web view. A
 * card form inside an app's own web view is exactly what a phishing screen
 * looks like, and people are right to distrust it; the browser shows a real
 * address bar and a real padlock. The cost is that returning is manual, so
 * this screen re-reads the order every time it comes back into focus and
 * believes the server rather than assuming the trip out went well.
 */

/** What a refused or failed request said, in the server's own words. */
function messageOf(e: unknown, fallback: string) {
  return e instanceof Error && e.message ? e.message : fallback;
}

type CheckoutAmounts = { kind: "minor"; totalCents: number; creditCents: number; dueCents: number } | { kind: "legacy"; orderTotal: number };
function checkoutAmounts(booking: CustomerBooking): CheckoutAmounts {
  const invalid = () => { throw new Error("This order's payment amount could not be verified. Refresh its status before paying."); };
  if (booking.currency !== undefined && (typeof booking.currency !== "string" || booking.currency.toUpperCase() !== "ZAR")) return invalid();
  if (booking.totalCents === undefined || booking.totalCents === null) {
    // A historical float is an order total, never proof of an amount due.
    // Existing credit without an integer total cannot be priced by this UI.
    if (booking.creditAppliedCents !== undefined && booking.creditAppliedCents !== 0 || !Number.isFinite(booking.total) || booking.total <= 0) return invalid();
    return { kind: "legacy", orderTotal: booking.total };
  }
  const total = booking.totalCents; const credit = booking.creditAppliedCents;
  // Prisma persists signed 32-bit minor units. No rounding or inferred credit
  // repairs an incomplete/malformed monetary snapshot from the server.
  if (booking.currency === undefined || !Number.isSafeInteger(total) || total < 0 || total > 2_147_483_647 || typeof credit !== "number" || !Number.isSafeInteger(credit) || credit < 0 || credit > total) return invalid();
  return { kind: "minor", totalCents: total, creditCents: credit, dueCents: total - credit };
}
const minorAmount = (amount: number) => `R ${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, "0")}`;

export default function CheckoutScreen() {
  const params = useLocalSearchParams<{ bookingId?: string }>();
  const bookingId = typeof params.bookingId === "string" ? params.bookingId : undefined;
  const [booking, setBooking] = useState<CustomerBooking | null>(null);
  const [opened, setOpened] = useState<CheckoutOpened | null>(null);
  /** The provider's answer about the attempt opened from this screen. */
  const [attempt, setAttempt] = useState<"pending" | "failed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** The server answered 401: the only failure that signing in can fix. */
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [identityReady, setIdentityReady] = useState(false);
  const [canPay, setCanPay] = useState(false);
  const scope = useRef<{ owner: string | null; bookingId: string | undefined; active: boolean }>({ owner: null, bookingId, active: false });
  const openedRef = useRef<{ owner: string; bookingId: string; value: CheckoutOpened } | null>(null);
  const uncertainRef = useRef(false);
  const inFlight = useRef<ReturnType<typeof requestSignal> | null>(null);
  const refresh = useRef<(() => void) | null>(null);

  const reset = useCallback(() => {
    inFlight.current?.cancel(); inFlight.current?.dispose(); inFlight.current = null;
    setBooking(null); setOpened(null); setAttempt(null); setError(null);
    setBusy(false); setNeedsSignIn(false); setIdentityReady(false); setCanPay(false);
  }, []);

  const load = useCallback(async () => {
    const owner = scope.current;
    if (!owner.active || !owner.owner || !owner.bookingId || inFlight.current) return;
    const work = requestSignal(); inFlight.current = work;
    const current = () => scope.current === owner && owner.active && inFlight.current === work;
    setLoading(true); setError(null); setBooking(null);
    try {
      const saved = openedRef.current;
      const tried = saved?.owner === owner.owner && saved.bookingId === owner.bookingId ? saved.value : null;
      let reconciliationUnknown = false;
      if (tried) {
        try {
          // This GET reads the original provider's reference; it never creates checkout.
          const verdict = await awaitWithSignal(verifyPayment(tried, owner.bookingId, work.signal), work.signal);
          if (!current()) return;
          if (verdict) setAttempt(verdict === "paid" ? null : verdict);
        } catch {
          if (!current()) return;
          // Preserve the original booking's visibility if the status service
          // is offline. It is never safe to infer a failed charge.
          reconciliationUnknown = true;
        }
      }
      let value = await awaitWithSignal(getBooking(owner.bookingId), work.signal);
      if (!current()) return;
      if (!value || value.id !== owner.bookingId || !["UNPAID", "PENDING", "FAILED", "PAID", "REFUNDED"].includes(value.paymentStatus ?? "")) throw new Error("This order's payment status could not be verified.");
      // After an app restart we may have lost the browser-handoff handle.
      // Read the SAME x402 attempt using the booking's original provider,
      // without opening another checkout or submitting any wallet proof.
      if (!tried && (value.paymentProvider === "x402" || value.paymentProvider === "x402-mainnet") &&
          !["PAID", "REFUNDED"].includes(value.paymentStatus ?? "") &&
          !["CANCELLED","COMPLETED"].includes(value.status)) {
        try {
          const status = await awaitWithSignal(verifyPayment({ mode: value.paymentProvider }, owner.bookingId, work.signal), work.signal);
          if (!current()) return;
          if (status === "paid") {
            const settled = await awaitWithSignal(getBooking(owner.bookingId), work.signal);
            if (!current()) return;
            if (settled?.id === owner.bookingId) value = settled;
          }
        } catch {
          // An unavailable reconciliation read is NOT proof of payment or
          // failure. The original order remains visible; do not resubmit.
          if (!current()) return;
          reconciliationUnknown = true;
        }
      }
      const amounts = checkoutAmounts(value);
      const options = await request<{ scope: string; providerLocked: boolean; provider: string; available: string[] }>(`/api/checkout?bookingId=${encodeURIComponent(owner.bookingId)}`, { signal: work.signal, cache: "no-store" });
      if (!current()) return;
      if (options.scope !== "booking" || typeof options.providerLocked !== "boolean" || !Array.isArray(options.available)) throw new Error("This order's original payment could not be checked.");
      setBooking(value); setOpened(tried); setNeedsSignIn(false);
      setCanPay((amounts.kind === "legacy" || amounts.dueCents > 0) && options.available.some(provider => ["x402", "x402-mainnet"].includes(provider)) && (!options.providerLocked || ["x402", "x402-mainnet"].includes(options.provider)));
      // After a lost POST, an unlocked row may still be awaiting its first
      // claim. Never race it with another initialization based on a quick GET.
      const resolved = ["PAID", "REFUNDED"].includes(value.paymentStatus ?? "") || ["CANCELLED", "COMPLETED"].includes(value.status);
      if (resolved) {
        uncertainRef.current = false; setUncertain(false);
      } else if (reconciliationUnknown) {
        uncertainRef.current = true; setUncertain(true);
        setError("The original payment's settlement cannot be independently checked. Check Orders before authorizing another wallet action.");
      } else if (options.providerLocked && ["x402", "x402-mainnet"].includes(options.provider)) {
        // Existing x402 ownership may be reopened for STATUS only, but cannot
        // be interpreted as proof that an ambiguous charge never happened.
        uncertainRef.current = false; setUncertain(false);
      } else if (uncertainRef.current) {
        setUncertain(true);
        setError("The original payment may still be starting. Check again or open your orders before taking another payment action.");
      }
    } catch (e) {
      if (!current()) return;
      setBooking(null); setOpened(null); setAttempt(null);
      setNeedsSignIn(e instanceof ApiError && e.status === 401);
      setError(messageOf(e, "Could not check the original payment. Open your orders before paying again."));
    } finally {
      work.dispose();
      if (current()) { inFlight.current = null; setLoading(false); }
    }
  }, []);

  useFocusEffect(useCallback(() => {
    let cancelled = false; let identityVersion = 0;
    reset(); setLoading(Boolean(bookingId));
    scope.current.active = false;
    const initialize = (id: string | null) => {
      if (cancelled) return;
      identityVersion += 1;
      const previous = scope.current;
      if (previous.active && previous.owner === id && previous.bookingId === bookingId) return;
      const changed = previous.owner !== id || previous.bookingId !== bookingId;
      previous.active = false; reset();
      if (changed) { openedRef.current = null; uncertainRef.current = false; setUncertain(false); }
      scope.current = { owner: id, bookingId, active: true };
      setIdentityReady(true);
      if (!id) { setNeedsSignIn(true); setLoading(false); setError("Sign in to check this order's payment."); return; }
      void load();
    };
    refresh.current = () => { void load(); };
    // Returning from the system checkout browser can resume the app without
    // changing the navigation route. Read authoritative status on that return.
    const appState = AppState.addEventListener("change", state => { if (state === "active") void load(); });
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => initialize(session?.user.id ?? null));
    const version = identityVersion; const initialization = requestSignal();
    void awaitWithSignal(currentSession(), initialization.signal).then(session => {
      if (identityVersion === version) initialize(session?.user.id ?? null);
    }).catch(() => { if (identityVersion === version) initialize(null); }).finally(() => initialization.dispose());
    return () => {
      cancelled = true; refresh.current = null; scope.current.active = false;
      initialization.cancel(); initialization.dispose(); subscription?.data.subscription.unsubscribe(); appState.remove(); reset();
    };
  }, [bookingId, load, reset]));

  async function pay() {
    const owner = scope.current;
    if (!identityReady || !canPay || !owner.active || !owner.owner || owner.bookingId !== bookingId || !bookingId || !booking || booking.id !== bookingId || inFlight.current || uncertainRef.current) return;
    if (["PAID", "REFUNDED"].includes(booking.paymentStatus ?? "") || ["CANCELLED", "COMPLETED"].includes(booking.status)) return;
    const work = requestSignal(); inFlight.current = work;
    const current = () => scope.current === owner && owner.active && inFlight.current === work;
    setBusy(true);
    setError(null);
    // A navigation blur can interrupt this await too. Keep the pending fact
    // before sending; returning to this same order first reads its ownership.
    uncertainRef.current = true;
    try {
      // The same order reopens the same provider attempt and reference, so a
      // second press after a decline or a dropped page cannot charge twice.
      const result = await awaitWithSignal(checkout(bookingId), work.signal);
      if (!current()) return;
      if (!["x402", "x402-mainnet"].includes(result.mode)) throw new Error("Only x402 wallet checkout is offered. Check Orders.");
      const url = safeX402CheckoutUrl(result.url, API_BASE, bookingId);
      uncertainRef.current = false; setUncertain(false);
      setOpened(result);
      openedRef.current = { owner: owner.owner, bookingId, value: result };
      setAttempt(null);
      // Open only the verified NOWWW x402 wallet review page.
      if (current()) await Linking.openURL(url);
    } catch (e) {
      if (!current()) return;
      // A pilot proposal, an unapproved store or a closed order is refused by
      // the server, and its sentence is the one the customer should read.
      uncertainRef.current = true; setUncertain(true);
      setError(`${messageOf(e, "Could not open the payment page")} Check the original payment before trying again.`);
    } finally {
      work.dispose();
      if (current()) { inFlight.current = null; setBusy(false); }
    }
  }

  if (!bookingId) {
    return (
      <View style={[styles.root, styles.centre]}>
        <Text style={styles.muted}>No order was given to pay for.</Text>
      </View>
    );
  }

  if (loading || booking && booking.id !== bookingId) {
    return (
      <View style={[styles.root, styles.centre]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!booking) {
    // Most often not signed in: an order is only shown to the account that placed it.
    return (
      <View style={styles.root}>
        <View style={[styles.card, styles.content]}>
          <Text style={styles.heading}>Pay for your order</Text>
          <Text style={styles.error} accessibilityRole="alert">{error ?? "That order could not be found."}</Text>
          {/* Sign in only when that is the problem: under "Booking not found"
              it sent somebody already signed in nowhere useful. */}
          {needsSignIn ? (
            <Pressable style={styles.button} onPress={() => router.push("/account")} accessibilityRole="button">
              <Text style={styles.buttonLabel}>Sign in</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.button} onPress={() => router.push("/orders")} accessibilityRole="button">
              <Text style={styles.buttonLabel}>Your orders</Text>
            </Pressable>
          )}
          {!needsSignIn ? <Pressable style={styles.button} onPress={() => refresh.current?.()} accessibilityRole="button"><Text style={styles.buttonLabel}>{uncertain ? "Check original payment" : "Check payment status"}</Text></Pressable> : null}
        </View>
      </View>
    );
  }

  const paid = booking.paymentStatus === "PAID";
  const closed = ["CANCELLED", "COMPLETED"].includes(booking.status) || booking.paymentStatus === "REFUNDED";
  const amounts = checkoutAmounts(booking);
  const failed = attempt === "failed" || booking.paymentStatus === "FAILED";
  // A started attempt the provider has not settled. Paying again reopens it.
  const started = !failed && (attempt === "pending" || booking.paymentStatus === "PENDING");

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => refresh.current?.()} tintColor={colors.primary} />}
    >
      <View style={styles.card}>
        <Text style={styles.heading}>
          {paid ? "Paid" : closed ? "This order is closed" : failed ? "Payment did not go through" : "Pay for your order"}
        </Text>
        <Text style={styles.muted}>{customerOrderLine(booking)}</Text>

        {/* Order value and the remaining provider charge are different. Only
            validated server minor units may describe credit or amount due. */}
        <Text style={styles.muted}>Order total</Text>
        <Text style={amounts.kind === "legacy" ? styles.total : styles.amount}>{amounts.kind === "minor" ? minorAmount(amounts.totalCents) : `R ${amounts.orderTotal.toFixed(2)}`}</Text>
        {amounts.kind === "minor" ? <>
          <Text style={styles.muted}>Credit applied</Text>
          <Text style={styles.amount}>{minorAmount(amounts.creditCents)}</Text>
          {!paid && !closed ? <><Text style={styles.muted}>Amount due</Text><Text style={styles.total}>{minorAmount(amounts.dueCents)}</Text></> : null}
        </> : <Text style={styles.notice}>The payment service will verify the amount remaining for this order.</Text>}

        {opened?.notice ? <Text style={styles.notice}>{opened.notice}</Text> : null}

        {opened?.testMode ? (
          // Somebody must never believe a test payment was real money.
          <Text style={styles.notice}>
            This is a test payment. No real money moves.
          </Text>
        ) : null}

        {!paid && !closed && failed ? (
          <Text style={styles.warn} accessibilityRole="alert">
            The payment service told us this payment was not completed. Your order is still open, and you can try paying again.
          </Text>
        ) : null}
        {!paid && !closed && started ? (
          <Text style={styles.notice}>
            A payment was started for this order and has not been confirmed yet. Continue only with this order’s original payment; check its status before trying again.
          </Text>
        ) : null}

        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}

        <Pressable style={styles.check} onPress={() => refresh.current?.()} disabled={busy} accessibilityRole="button"><Text style={styles.checkLabel}>{uncertain ? "Check original payment" : "Check payment status"}</Text></Pressable>

        {paid || closed ? (
          <Pressable
            style={styles.button}
            onPress={() => router.push({ pathname: "/track", params: { id: booking.id } })}
            accessibilityRole="button"
          >
            <Text style={styles.buttonLabel}>See your order</Text>
          </Pressable>
        ) : uncertain ? <Text style={styles.notice}>Payment confirmation is uncertain. No additional checkout will be opened until its original status is checked.</Text> : amounts.kind === "minor" && amounts.dueCents === 0 ? <Text style={styles.notice}>No amount remains to be charged. Check payment status to continue.</Text> : !canPay ? <Text style={styles.notice}>This payment is not available in this app right now. Check this order on the website or contact support; do not start a separate payment.</Text> : (
          <>
            <Pressable
              style={[styles.button, busy && styles.busy]}
              onPress={() => void pay()}
              disabled={busy || !identityReady}
              accessibilityRole="button"
            >
              {busy ? <ActivityIndicator color={colors.onPrimary} /> : (
                <Text style={styles.buttonLabel}>
                  {failed ? "Review original payment" : started || opened ? "Continue x402 review" : "Review x402 wallet payment"}
                </Text>
              )}
            </Pressable>
            {opened?.url && ["x402", "x402-mainnet"].includes(opened.mode) ? (
              <Text style={styles.note}>
                NOWWW wallet review opened in your browser. You may need to sign in
                there with the same account you used in this app. Return here
                afterwards to check the original order. A payment is not marked
                paid until its settlement is independently verified.
              </Text>
            ) : null}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centre: { alignItems: "center", justifyContent: "center" },
  content: { padding: 16 },
  card: {
    backgroundColor: colors.surface, borderRadius: 16, padding: 20, gap: 8,
    borderWidth: 1, borderColor: colors.border,
  },
  heading: { color: colors.text, fontSize: 22, fontFamily: fonts.bold },
  muted: { color: colors.muted, fontSize: 14, fontFamily: fonts.regular },
  total: { color: colors.primary, fontSize: 30, marginVertical: 8, fontFamily: fonts.bold },
  amount: { color: colors.text, fontSize: 16, fontFamily: fonts.medium },
  notice: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 4, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, marginTop: 8, fontFamily: fonts.regular },
  warn: { color: colors.warning, fontSize: 14, lineHeight: 20, marginTop: 8, fontFamily: fonts.semibold },
  button: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14,
    alignItems: "center", justifyContent: "center", marginTop: 16, minHeight: 48,
  },
  busy: { opacity: 0.7 },
  check: { paddingVertical: 14, minHeight: 48, alignItems: "center", justifyContent: "center" },
  checkLabel: { color: colors.primary, fontSize: 14, fontFamily: fonts.medium },
  buttonLabel: { color: colors.onPrimary, fontSize: 16, fontFamily: fonts.bold },
  note: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 12, fontFamily: fonts.regular },
});
