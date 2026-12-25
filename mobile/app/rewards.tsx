import { useCallback, useRef, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator, ScrollView, RefreshControl } from "react-native";
import { useFocusEffect } from "expo-router";
import { colors, fonts } from "../src/theme";
import { rewards } from "../src/api";
import {usePrivateOrderAccount} from "../src/use-private-order-account";

/**
 * Reward credit.
 *
 * `enabled` is read and obeyed. Rewards are switched off on this deployment,
 * and a wallet screen that looks live while the server grants nothing is the
 * same fault as the invented offers -- it implies money that is not coming.
 * So when it is off, the screen says so and shows nothing else.
 *
 * Available, pending and reserved are three different things and are shown as
 * three, because "your balance" that includes credit you cannot spend yet is a
 * number somebody will try to spend.
 */
type Data = Awaited<ReturnType<typeof rewards>> | null;

export default function RewardsScreen() {
  const account=usePrivateOrderAccount();
  if(!account)return <View style={[styles.root,styles.centre]}><ActivityIndicator color={colors.primary}/></View>;
  return <AccountRewards key={account.generation} subject={account.id}/>;
}
function AccountRewards({subject}:{subject:string|null}) {
  const [data, setData] = useState<Data>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const revision=useRef(0);
  const load = useCallback(async () => {
    const run=++revision.current;
    setData(null);setError(null);setLoading(true);
    try {
      if(!subject)throw new Error("Sign in to see your rewards.");
      const result=await rewards(subject);
      if(run===revision.current)setData(result);
    } catch(e) {
      if(run===revision.current)setError(e instanceof Error?e.message:"Could not load your credit");
    } finally {
      if(run===revision.current)setLoading(false);
    }
  },[subject]);

  useFocusEffect(useCallback(()=>{void load();return()=>{revision.current++;};},[load]));

  if (loading) {
    return (
      <View style={[styles.root, styles.centre]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={colors.primary} />}
    >
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">{error}</Text>
      ) : null}

      {data && !data.enabled ? (
        <View style={styles.card}>
          <Text style={styles.heading}>Rewards are not running yet</Text>
          <Text style={styles.muted}>
            No new credit is being earned. Existing recorded balances are retained for review.
          </Text>
        </View>
      ) : data ? (
        <>
          {data.historyReviewRequired?<Text style={styles.muted} accessibilityLiveRegion="polite">Reward progress counts only verified paid orders. Some earlier orders need review.</Text>:null}
          <View style={styles.card}>
            <Text style={styles.label}>Available to spend</Text>
            <Text style={styles.big}>R {(data.balance.availableCents / 100).toFixed(2)}</Text>
            {/* Three numbers, not one. A balance that includes credit you
                cannot spend yet is a number somebody will try to spend. */}
            {data.balance.pendingCents > 0 ? (
              <Text style={styles.muted}>
                R {(data.balance.pendingCents / 100).toFixed(2)} earned but not yet available
              </Text>
            ) : null}
            {data.balance.reviewCents>0?<Text style={styles.muted}>R {(data.balance.reviewCents/100).toFixed(2)} recorded credit under review; not spendable.</Text>:null}
            {data.balance.reviewReservedCents>0?<Text style={styles.muted}>Applied credit requires verification before checkout.</Text>:null}
            {data.balance.reservedCents > 0 ? (
              <Text style={styles.muted}>
                R {(data.balance.reservedCents / 100).toFixed(2)} held against an unpaid order
              </Text>
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>Your tier</Text>
            <Text style={styles.heading}>{data.tier.label}</Text>
            <Text style={styles.muted}>
              {data.tier.ordersInWindow} verified paid orders in the last {data.tier.windowDays} days
            </Text>
          </View>

          {data.referral.code ? (
            <View style={styles.card}>
              <Text style={styles.label}>Your referral code</Text>
              <Text style={styles.code}>{data.referral.code}</Text>
              {/* The server's own wording, which says plainly whether credit is
                  actually coming. Rewriting it here is how a promise drifts. */}
              <Text style={styles.muted}>{data.referral.note}</Text>
            </View>
          ) : null}

          {data.terms.lines.length ? (
            <View style={styles.card}>
              <Text style={styles.label}>Terms</Text>
              {data.terms.lines.map((t) => <Text key={t} style={styles.muted}>· {t}</Text>)}
            </View>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centre: { alignItems: "center", justifyContent: "center" },
  content: { padding: 16, gap: 12 },
  card: {
    backgroundColor: colors.surface, borderRadius: 16, padding: 20, gap: 6,
    borderWidth: 1, borderColor: colors.border,
  },
  label: { color: colors.muted, fontSize: 13, fontFamily: fonts.regular },
  heading: { color: colors.text, fontSize: 20, fontFamily: fonts.bold },
  big: { color: colors.primary, fontSize: 30, fontFamily: fonts.bold },
  code: { color: colors.primary, fontSize: 22, letterSpacing: 2, fontFamily: fonts.bold },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, fontFamily: fonts.regular },
});
