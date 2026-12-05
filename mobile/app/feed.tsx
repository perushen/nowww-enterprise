import { useCallback, useState } from "react";
import {
  View, Text, Pressable, FlatList, StyleSheet, RefreshControl, ActivityIndicator, ScrollView,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as Location from "expo-location";
import { colors, fonts } from "../src/theme";
import { PILOT_PROPOSAL_TAG } from "../src/pilot-proposal";
import { catalogue, type CatalogueMerchant, type CatalogueProduct } from "../src/api";

/**
 * What is actually for sale, from merchants that actually exist.
 *
 * This screen used to ship four invented shops -- FreshMart, Farm Gate, Snack
 * Hub, Cellar Door -- with prices this app made up and a R35 delivery fee it
 * also made up, all of it presented as orderable. Tapping Order posted a
 * fabricated total to an endpoint that had stopped accepting it, so nothing
 * could be bought and everything shown was fiction.
 *
 * Ordering is deliberately not wired back up here yet: a basket is priced from
 * a reviewed quote and confirming one is money, so it belongs on a screen that
 * shows what is being charged before it charges it. Until then this browses
 * honestly and says so, which is better than a button that lies.
 */

type Row = { merchant: CatalogueMerchant; product: CatalogueProduct };

/**
 * The service types the catalogue can be narrowed by.
 *
 * Taken from the platform's own list rather than invented here, and limited to
 * the ones a shopper browses. RIDE and DELIVERY are services, not shelves, and
 * putting them in a shop filter would offer a category with nothing in it.
 */
const SERVICES = ["GROCERY", "PHARMACY", "LIQUOR", "FASHION", "BEAUTY"] as const;

export default function FeedScreen() {
  const [service, setService] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // A position narrows the list to shops that can reach you. Without it the
      // list is still real, just not filtered -- so permission is asked for,
      // not required.
      let where: { lat?: number; lng?: number } = {};
      const permission = await Location.getForegroundPermissionsAsync();
      if (permission.granted) {
        const fix = await Location.getLastKnownPositionAsync();
        if (fix) where = { lat: fix.coords.latitude, lng: fix.coords.longitude };
      }

      const data = await catalogue({ ...where, ...(service ? { service } : {}) });
      setNotice(data.located ? data.coverageNotice : null);
      setRows(
        data.merchants.flatMap((merchant) =>
          merchant.products.map((product) => ({ merchant, product })),
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load shops");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [service]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (loading && !rows.length) {
    return (
      <View style={[styles.root, styles.centre]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.product.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => void load()} tintColor={colors.primary} />
        }
        ListHeaderComponent={
          <View>
            <Text style={styles.sub}>Groceries and meals near you.</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filters}>
              <Pressable
                onPress={() => setService(null)}
                style={[styles.chip, !service && styles.chipOn]}
                accessibilityRole="radio"
                accessibilityState={{ selected: !service }}
              >
                <Text style={[styles.chipText, !service && styles.chipTextOn]}>All</Text>
              </Pressable>
              {SERVICES.map((s) => (
                <Pressable
                  key={s}
                  onPress={() => setService(s)}
                  style={[styles.chip, service === s && styles.chipOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: service === s }}
                >
                  <Text style={[styles.chipText, service === s && styles.chipTextOn]}>
                    {s.toLowerCase()}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            {notice ? <Text style={styles.notice}>{notice}</Text> : null}
            {error ? (
              <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          error ? null : (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No shops are listed near you yet</Text>
              <Text style={styles.sub}>
                This is the real list. When merchants in your area come online they appear here.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.name}>{item.product.name}</Text>
            <Text style={styles.vendor}>
              {item.merchant.businessName}
              {typeof item.merchant.distanceKm === "number" ? ` · ${item.merchant.distanceKm} km` : ""}
            </Text>
            {item.merchant.proposalOnly ? <Text style={styles.proposal}>{PILOT_PROPOSAL_TAG}</Text> : null}
            <View style={styles.row}>
              <Text style={styles.price}>R {item.product.price.toFixed(2)}</Text>
              {/* A merchant that has not agreed to supply at this price must be
                  visible as such before somebody reads the number, not after. */}
              {item.product.priceConfirmed === false || item.merchant.proposalOnly ? (
                <Text style={styles.unconfirmed}>Price to be confirmed</Text>
              ) : null}
            </View>
          </View>
        )}
      />
      <Pressable style={styles.askBtn} onPress={() => router.push("/")} accessibilityRole="button">
        <Text style={styles.askText}>Ask Noah to put an order together</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centre: { alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 12 },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  filters: { marginTop: 10, marginBottom: 2 },
  chip: {
    paddingHorizontal: 14, minHeight: 40, borderRadius: 20, justifyContent: "center",
    marginRight: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  chipOn: { borderColor: colors.primary },
  chipText: { color: colors.muted, fontSize: 13, textTransform: "capitalize", fontFamily: fonts.regular },
  chipTextOn: { color: colors.primary, fontFamily: fonts.regular },
  notice: { color: colors.muted, fontSize: 12, marginTop: 6, lineHeight: 17, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, marginTop: 10, fontFamily: fonts.regular },
  empty: { paddingVertical: 40, gap: 8 },
  emptyTitle: { color: colors.text, fontSize: 17, fontFamily: fonts.bold },
  card: {
    backgroundColor: colors.surface, borderRadius: 14, padding: 16, gap: 6,
    borderWidth: 1, borderColor: colors.border,
  },
  name: { color: colors.text, fontSize: 16, fontFamily: fonts.bold },
  vendor: { color: colors.muted, fontSize: 13, fontFamily: fonts.regular },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
  price: { color: colors.primary, fontSize: 18, fontFamily: fonts.bold },
  unconfirmed: { color: colors.muted, fontSize: 12, fontFamily: fonts.regular },
  proposal: { color: colors.muted, fontSize: 12, marginTop: 4, fontFamily: fonts.semibold },
  askBtn: {
    margin: 16, minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  askText: { color: colors.text, fontSize: 15, fontFamily: fonts.semibold },
});
