import { useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { colors, fonts } from "../src/theme";
import { confirmRide, quoteRide, type RideQuote } from "../src/api";
import * as Location from "expo-location";

export default function RideScreen() {
  const [pickup, setPickup] = useState("Umhlanga Rocks");
  const [dropoff, setDropoff] = useState("King Shaka International Airport");
  const [loading, setLoading] = useState(false);
  const [quote, setQuote] = useState<RideQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Opened from Noah's ride suggestion, with the places Noah resolved -- never
  // the customer's whole sentence (lib/noah-links.ts). A new suggestion
  // replaces what was there, and an old fare no longer applies.
  // Taken while rendering, as each suggestion arrives: the screen stays mounted.
  const params = useLocalSearchParams<{ pickup?: string; destination?: string }>();
  const suggested = `${params.pickup ?? ""}\n${params.destination ?? ""}`;
  const [seen, setSeen] = useState("\n");
  if (suggested !== seen) {
    setSeen(suggested);
    if (typeof params.pickup === "string" && params.pickup.trim()) setPickup(params.pickup.slice(0, 200));
    if (typeof params.destination === "string" && params.destination.trim()) setDropoff(params.destination.slice(0, 200));
    setQuote(null);
  }

  /**
   * Addresses become coordinates on the device, because the fare is priced
   * from a real road route and a route needs points rather than words.
   */
  async function coordsFor(address: string) {
    const [hit] = await Location.geocodeAsync(address);
    if (!hit) throw new Error(`Could not find "${address}". Try a more specific address.`);
    return { address, lat: hit.latitude, lng: hit.longitude };
  }

  async function getQuote() {
    setLoading(true);
    setError(null);
    setQuote(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        throw new Error("Location permission is needed to work out the fare for this trip.");
      }
      const [from, to] = await Promise.all([coordsFor(pickup), coordsFor(dropoff)]);
      setQuote(await quoteRide({ pickup: from, dropoff: to }));
    } catch (e) {
      // No fare is shown when none was issued. Showing an estimate here is how
      // this screen came to have a hardcoded R89 in the first place.
      setError(e instanceof Error ? e.message : "Could not price that trip");
    } finally {
      setLoading(false);
    }
  }

  async function book() {
    if (!quote) return;
    setLoading(true);
    setError(null);
    try {
      // The price travels in the token, so what is charged is what was shown.
      const { bookingId } = await confirmRide(quote.token);
      setQuote(null);
      // Straight to payment. A booked ride that is never paid for is a ride
      // nobody is dispatched to, and leaving the customer on this screen with
      // an alert was how that happened.
      router.push({ pathname: "/checkout", params: { bookingId } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not book that ride");
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.root}>
      <Text style={styles.sub}>Safe rides with smart matching.</Text>
      <Text style={styles.label}>Pickup</Text>
      <TextInput
        style={styles.input}
        value={pickup}
        onChangeText={setPickup}
        placeholderTextColor={colors.muted}
      />
      <Text style={styles.label}>Dropoff</Text>
      <TextInput
        style={styles.input}
        value={dropoff}
        onChangeText={setDropoff}
        placeholderTextColor={colors.muted}
      />
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      {quote ? (
        <View style={styles.fare}>
          {/* The server's number, for this route. Not an estimate, and not this
              app's opinion -- confirming charges exactly this. */}
          <Text style={styles.fareLabel}>Your fare</Text>
          <Text style={styles.fareValue}>R {(quote.totalCents / 100).toFixed(2)}</Text>
          <Text style={styles.fareDetail}>
            {quote.distanceKm.toFixed(1)} km · about {Math.round(quote.durationMin)} min
          </Text>
        </View>
      ) : null}

      <Pressable
        style={styles.btn}
        onPress={() => void (quote ? book() : getQuote())}
        disabled={loading || !pickup.trim() || !dropoff.trim()}
        accessibilityRole="button"
      >
        {loading ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <Text style={styles.btnText}>{quote ? "Confirm ride" : "Get a fare"}</Text>
        )}
      </Pressable>

      {quote ? (
        <Pressable onPress={() => setQuote(null)} accessibilityRole="button" style={styles.change}>
          <Text style={styles.changeText}>Change the trip</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, padding: 16 },
  error: { color: colors.danger, fontSize: 14, marginTop: 12, fontFamily: fonts.regular },
  fareDetail: { color: colors.muted, fontSize: 13, marginTop: 4, fontFamily: fonts.regular },
  change: { alignItems: "center", paddingVertical: 14, minHeight: 48, justifyContent: "center" },
  changeText: { color: colors.muted, fontSize: 15, fontFamily: fonts.regular },
  sub: { color: colors.muted, marginBottom: 20, fontFamily: fonts.regular },
  label: { color: colors.muted, marginBottom: 6, fontSize: 13, fontFamily: fonts.regular },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    color: colors.text,
    paddingHorizontal: 14,
    height: 48,
    marginBottom: 14,
    fontFamily: fonts.regular,
  },
  fare: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginVertical: 8,
  },
  fareLabel: { color: colors.muted, fontSize: 13, fontFamily: fonts.regular },
  fareValue: {
    color: colors.primary,
    fontSize: 28,
    marginTop: 4,
    fontFamily: fonts.extrabold,
  },
  btn: {
    backgroundColor: colors.primary,
    borderRadius: 14,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  btnText: { color: colors.onPrimary, fontSize: 16, fontFamily: fonts.extrabold },
});
